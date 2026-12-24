import { inMajorUnits } from '#/lib/money.ts';
import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { PluginMember } from '@erxes/plugin-sdk';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { customers } from '#/db/schema/customers.ts';
import { properties, rooms } from '#/db/schema/property.ts';
import { CHECK_STATUSES, checks, ORDER_TYPES } from '#/db/schema/checks.ts';
import { needs, reads, writes } from '#/orpc.ts';
import { type FilterFields, Narrow, narrowed } from '#/modules/listFilter.ts';
import { inHouseFor } from '#/modules/services/queries/stays.ts';
import { totalOf } from '#/modules/folios/services/balances.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { fail } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import { firstPageTotal, Page, pageOf, pageOutput } from '#/lib/pagination.ts';
import {
  Check,
  CheckLine,
  discountSql,
  linesOf,
  loadCheck,
  lockOpenCheck,
  selectChecks,
  subtotalSql,
} from '../models/model.ts';
import { openCheck, tableAt } from '../services/openCheck.ts';
import { assertWithinLimit } from '#/modules/approvals/services/gate.ts';
import { touchDoc } from '#/modules/stock/documents.ts';
import { checkDoc } from '../services/stock.ts';
import { chargedTotal } from '../queries/charged.ts';
import { quotedCheckLines, refreshCheckPrices } from '../services/checkPrices.ts';
import { chargesOf, dueOf } from '../services/pricing.ts';
import { inProperty, inOutlet, ofRecord, outletsOf, Within } from '#/modules/access/scope.ts';
import { lineProcedures } from './lines.ts';
import { settleProcedures, checkReduction } from './settle.ts';
import { summary } from './summary.ts';

const FILTER: FilterFields = {
  'subject.number': { expr: checks.number, type: 'text' },
  'subject.tableName': { expr: checks.tableName, type: 'text' },
  'subject.outletId': { expr: checks.outletId, type: 'select' },
  'subject.status': { expr: checks.status, type: 'select' },
  'subject.roomNumber': { expr: rooms.number, type: 'text' },
  'subject.total': {
    expr: inMajorUnits(sql`(${subtotalSql} - ${discountSql})`, properties.currency),
    type: 'number',
  },
  'subject.createdBy': { expr: checks.createdBy, type: 'member' },
  'subject.createdAt': { expr: checks.createdAt, type: 'date' },
  'subject.closedAt': { expr: checks.closedAt, type: 'date' },
};

const list = reads(PERMISSIONS.checkView)
  .use(inProperty())
  .route({
    summary:
      'List checks at an outlet or property, open or closed, newest first; only the member’s outlets when PMS names any',
  })
  .input(
    Page.extend(Narrow.shape).extend({
      propertyId: Id,
      outletId: Id.optional(),
      statuses: z.array(z.enum(CHECK_STATUSES)).max(3).optional(),
    }),
  )
  .output(pageOutput(Check))
  .handler(async ({ input, context: { tx, member } }) => {
    const named = await outletsOf(tx, member);

    if (named && input.outletId && !named.includes(input.outletId)) {
      throw fail('NOT_IN_OUTLET', 'You do not work at this outlet', { outletId: input.outletId });
    }

    const query = selectChecks(tx).where(
      and(
        eq(checks.propertyId, input.propertyId),
        input.outletId ? eq(checks.outletId, input.outletId) : undefined,
        named ? inArray(checks.outletId, named) : undefined,
        input.statuses?.length ? inArray(checks.status, input.statuses) : undefined,
        narrowed(input, {
          fields: FILTER,
          search: [checks.number, checks.tableName, rooms.number, customers.name],
          userId: member.userId,
        }),
        input.cursor
          ? sql`(${checks.createdAt}, ${checks.id}) < (select c.created_at, c.id from pms_checks c where c.id = ${input.cursor})`
          : undefined,
      ),
    );

    const total = await firstPageTotal(tx, input.cursor, query);

    const rows = await query
      .orderBy(desc(checks.createdAt), desc(checks.id))
      .limit(input.limit + 1);

    return { ...pageOf(rows, input.limit), ...total };
  });

/**
 * A check with its lines and what it is due with the property's tax. Billed on a walk-in folio of
 * its own, that folio says what was paid and what is left. One charged to a room is the stay's to
 * pay, with the rest of its folio, so it shows neither.
 */
const CheckDetail = Check.extend({
  lines: z.array(CheckLine),
  tax: z.int(),
  due: z.int(),
  paid: z.int().nullable(),
  balance: z.int().nullable(),
});

const detail = async (tx: Tx, member: PluginMember, id: string, review: boolean) => {
  await tx
    .select({ id: checks.id })
    .from(checks)
    .where(eq(checks.id, id))
    .for(review ? 'update' : 'share');
  const check = await loadCheck(tx, id);

  const lines =
    check.status === 'open'
      ? await (review ? refreshCheckPrices : quotedCheckLines)(tx, check)
      : await linesOf(tx, id);

  const subtotal = lines.reduce((sum, line) => sum + line.unitPrice * line.quantity, 0);

  const discount =
    check.discountKind === 'percent'
      ? Math.round((subtotal * check.discountValue) / 100)
      : Math.min(subtotal, check.discountValue);

  const priced = { ...check, subtotal, discount, total: subtotal - discount };

  const bill =
    check.status === 'closed'
      ? await chargedTotal(
          tx,
          check.id,
          lines.map((line) => line.id),
        )
      : dueOf(
          chargesOf(await rulesFor(tx, await loadProperty(tx, check.propertyId)), priced, lines),
        );

  const folio = check.folioId && !check.reservationId ? await totalOf(tx, check.folioId) : null;

  return {
    ...priced,
    lines,
    ...bill,
    paid: folio && folio.paid - folio.refunded,
    balance: folio?.balance ?? null,
  };
};

const get = reads(PERMISSIONS.checkView)
  .use(ofRecord('check'))
  .use(inOutlet('check'))
  .route({
    summary: 'Get one check with its lines, tax, what it is due and what its folio was paid',
  })
  .input(Within.extend({ id: Id }))
  .output(CheckDetail)
  .handler(({ input, context: { tx, member } }) => detail(tx, member, input.id, false));

/** Opening a ticket at the till updates its stored price so the floor shows the same amount. */
const review = writes(PERMISSIONS.checkWork)
  .use(ofRecord('check'))
  .use(inOutlet('check'))
  .route({ summary: 'Refresh an open ticket at current prices and show its detail' })
  .input(Within.extend({ id: Id }))
  .output(CheckDetail)
  .handler(({ input, context: { tx, member } }) => {
    needs(member, PERMISSIONS.checkView, 'view this check');

    return detail(tx, member, input.id, true);
  });

const Covers = z.int().min(1).max(500).nullable();

/**
 * The outlet's table a check sits at, in use; null for none. Room service names the in-house
 * guest's reservation instead (`NOT_IN_HOUSE` once they left), and sits at no table.
 */
const open = writes(PERMISSIONS.checkWork)
  .use(ofRecord('outlet', 'outletId'))
  .use(inOutlet('outlet', 'outletId'))
  .route({ summary: "Open a check at an outlet's table, at none, or for a guest's room" })
  .input(
    Within.extend({
      outletId: Id,
      tableId: Id.nullable().default(null),
      covers: Covers.default(null),
      roomReservationId: Id.nullable().default(null),
    }).refine((input) => !(input.tableId && input.roomReservationId), {
      message: 'Room service sits at no table',
      path: ['tableId'],
    }),
  )
  .output(Check)
  .handler(async ({ input: { propertyId: _property, ...input }, context: { tx, member } }) =>
    loadCheck(tx, await openCheck(tx, member, input)),
  );

/** Moves a check to another table of its outlet, or none, or changes how many sit at it. */
const update = writes(PERMISSIONS.checkWork)
  .use(ofRecord('check'))
  .use(inOutlet('check'))
  .route({
    summary: 'Move a check to another table, change how many sit at it or whether it is taken away',
  })
  .input(
    Within.extend({
      id: Id,
      tableId: Id.nullable().optional(),
      covers: Covers.optional(),
      orderType: z.enum(ORDER_TYPES).exclude(['room_service']).optional(),
    }).refine(
      (input) =>
        input.tableId !== undefined || input.covers !== undefined || input.orderType !== undefined,
      { message: 'Change at least one field' },
    ),
  )
  .output(Check)
  .handler(async ({ input: { id, tableId, covers, orderType }, context: { tx } }) => {
    const check = await lockOpenCheck(tx, id);

    // A room-service check goes to its guest's room; it is not eaten in or taken away.
    if (orderType && check.roomReservationId)
      throw fail('ROOM_SERVICE_ORDER', 'A room-service check goes to its room');

    await tx
      .update(checks)
      .set({
        covers,
        orderType,
        ...(tableId === undefined ? {} : await tableAt(tx, check.outletId, tableId)),
      })
      .where(eq(checks.id, id));

    return loadCheck(tx, id);
  });

export const VoidCheckInput = Within.extend({ id: Id, reason: z.string().trim().min(1).max(200) });

/**
 * Voids an open check: what it held was never served or never charged. One whose total is above
 * the property's approval limit is refused with `APPROVAL_REQUIRED` unless another member
 * `approved` it.
 */
export const voidOpenCheck = async (
  tx: Tx,
  member: PluginMember,
  input: Pick<z.infer<typeof VoidCheckInput>, 'id' | 'reason'>,
  approved = false,
) => {
  const check = await lockOpenCheck(tx, input.id);

  if (!approved) {
    await assertWithinLimit(
      tx,
      check.propertyId,
      await checkReduction(tx, await loadCheck(tx, check.id)),
    );
  }

  await tx
    .update(checks)
    .set({
      status: 'voided',
      voidReason: input.reason,
      closedAt: new Date(),
      closedBy: member.userId,
    })
    .where(eq(checks.id, check.id));

  const voided = await loadCheck(tx, check.id);

  // Its goods go back on the outlet's shelf.
  await touchDoc(tx, checkDoc(check.id));

  // What a voided check held stays on record, with who voided it and why.
  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: 'pms.check.voided',
    targetType: 'check',
    targetId: check.id,
    targetLabel: check.number,
    changes: {
      reason: input.reason,
      total: voided.total,
      lines: (await linesOf(tx, check.id)).map(({ name, quantity }) => ({ name, quantity })),
    },
  });

  return voided;
};

const voidCheck = writes(PERMISSIONS.checkWork)
  .use(ofRecord('check'))
  .use(inOutlet('check'))
  .route({
    summary:
      "Void an open check with a reason; above the property's approval limit, APPROVAL_REQUIRED",
  })
  .input(VoidCheckInput)
  .output(Check)
  .handler(({ input, context: { tx, member } }) => voidOpenCheck(tx, member, input));

export const checkProcedures = {
  list,
  get,
  review,
  open,
  update,
  void: voidCheck,
  summary,
  ...lineProcedures,
  ...settleProcedures,
  inHouse: inHouseFor(PERMISSIONS.checkWork),
};
