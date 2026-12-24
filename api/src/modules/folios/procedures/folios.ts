import { inMajorUnits } from '#/lib/money.ts';
import { and, asc, desc, eq, or, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type FilterFields, Narrow, narrowed } from '#/modules/listFilter.ts';
import { recordAudit } from '#/db/outbox.ts';
import { checkLines, checks } from '#/db/schema/checks.ts';
import { customers } from '#/db/schema/customers.ts';
import { FOLIO_STATUSES, folioItems, folioPayments, folios } from '#/db/schema/folios.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { reads, writes } from '#/orpc.ts';
import { Id } from '#/lib/validation.ts';
import { firstPageTotal, Page, pageOf, pageOutput } from '#/lib/pagination.ts';
import { chargeProcedures } from './charges.ts';
import { splitProcedures } from './splits.ts';
import {
  Folio,
  folioColumns,
  FolioItem,
  FolioPayment,
  itemColumns,
  lockFolio,
  paymentColumns,
  SYSTEM_SOURCES,
} from '../models/model.ts';
import { Totals, totalOf, totalsOf, withTotals } from '../services/balances.ts';
import { stayFolios } from '../services/routing.ts';
import { assertNoOpenOrders } from '#/modules/services/models/model.ts';
import { voidPendingInvoices } from '../services/invoices.ts';
import { receiptable } from '../services/receiptGroups.ts';
import { fail, found } from '#/lib/errors.ts';
import { ofCheckOr, rightOrCheckPay } from '#/modules/access/checkFolio.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';

const Listed = Folio.extend({
  reservationNumber: z.string().nullable(),
  /** The group the reservation belongs to; a master folio names its own in `groupId`. */
  reservationGroupId: z.string().nullable(),
  groupName: z.string().nullable(),
  customerId: z.string().nullable(),
  customerName: z.string().nullable(),
  /** The reservation's room and stay dates; null for a group's master folio. */
  roomNumber: z.string().nullable(),
  checkIn: z.string().nullable(),
  checkOut: z.string().nullable(),
  totals: Totals,
});

const BALANCE = sql`(
  (select coalesce(sum(i.amount), 0) from pms_folio_items i
    where i.folio_id = ${folios.id} and i.voided_at is null)
  - (select coalesce(sum(p.paid_amount - p.refunded_amount), 0) from pms_folio_payments p
    where p.folio_id = ${folios.id}))`;

// A split folio's payer, else the reservation's booker.
const PAYER = sql<string | null>`coalesce(${folios.payerId}, ${reservations.customerId})`;

const listed = {
  ...folioColumns,
  reservationNumber: reservations.number,
  reservationGroupId: reservations.groupId,
  groupName: sql<string | null>`(select g.group_name from pms_reservations g
    where g.property_id = ${folios.propertyId} and g.group_id = ${folios.groupId}
    order by g.number, g.id limit 1)`,
  customerId: PAYER,
  customerName: customers.name,
  roomNumber: sql<
    string | null
  >`(select r.number from pms_rooms r where r.id = ${reservations.roomId})`,
  checkIn: reservations.checkIn,
  checkOut: reservations.checkOut,
};

const FILTER: FilterFields = {
  'subject.number': { expr: folios.number, type: 'text' },
  'subject.reservationNumber': { expr: reservations.number, type: 'text' },
  'subject.customerName': { expr: customers.name, type: 'text' },
  'subject.status': { expr: folios.status, type: 'select' },
  'subject.balance': { expr: inMajorUnits(BALANCE, folios.currency), type: 'number' },
  'subject.unsettled': { expr: sql`(${BALANCE} <> 0)`, type: 'boolean' },
  'subject.createdAt': { expr: folios.createdAt, type: 'date' },
  'subject.closedAt': { expr: folios.closedAt, type: 'date' },
};

const list = reads(PERMISSIONS.folioView)
  .use(inProperty())
  .route({
    summary:
      "List a property's folios with totals in minor units, newest first unless oldestFirst is set. Filter by status or unsettled.",
  })
  .input(
    Page.extend(Narrow.shape).extend({
      propertyId: Id,
      status: z.enum(FOLIO_STATUSES).optional(),
      unsettled: z.boolean().optional(),
      oldestFirst: z.boolean().optional(),
    }),
  )
  .output(pageOutput(Listed))
  .handler(async ({ input, context: { tx, member, property } }) => {
    const sort = input.oldestFirst ? asc : desc;
    const afterCursor = input.oldestFirst ? sql`>` : sql`<`;

    const query = tx
      .select(listed)
      .from(folios)
      .leftJoin(reservations, eq(reservations.id, folios.reservationId))
      .leftJoin(customers, eq(customers.customerId, PAYER))
      .where(
        and(
          eq(folios.propertyId, property.id),
          input.status ? eq(folios.status, input.status) : undefined,
          input.unsettled ? sql`${BALANCE} <> 0` : undefined,
          narrowed(input, {
            fields: FILTER,
            search: [folios.number, reservations.number, customers.name],
            userId: member.userId,
          }),
          input.cursor
            ? sql`(${folios.createdAt}, ${folios.id}) ${afterCursor} (select f.created_at, f.id from pms_folios f where f.id = ${input.cursor})`
            : undefined,
        ),
      );

    const total = await firstPageTotal(tx, input.cursor, query);

    const rows = await query
      .orderBy(sort(folios.createdAt), sort(folios.id))
      .limit(input.limit + 1);

    const page = pageOf(rows, input.limit);

    const totals = await totalsOf(
      tx,
      page.items.map((folio) => folio.id),
    );

    return {
      items: page.items.map((folio) => ({
        ...folio,
        totals: totals.get(folio.id) ?? { charges: 0, paid: 0, refunded: 0, balance: 0 },
      })),
      nextCursor: page.nextCursor,
      ...total,
    };
  });

const get = reads(rightOrCheckPay(PERMISSIONS.folioView))
  .use(ofRecord('folio'))
  .use(ofCheckOr(PERMISSIONS.folioView, 'folio', 'id'))
  .route({
    summary: 'Get one folio by id with its charge lines, payments and totals in minor units',
  })
  .input(Within.extend({ id: Id }))
  .output(
    Listed.extend({
      // The restaurant check a line came from, so the desk can open it.
      items: z.array(
        FolioItem.extend({ checkId: z.string().nullable(), checkNumber: z.string().nullable() }),
      ),
      // Whether the payment gets an eBarimt receipt of its own (`receipt.issue`).
      payments: z.array(FolioPayment.extend({ receiptable: z.boolean() })),
      // Every folio of the folio's stay, this one included, the main one first.
      stayFolios: z.array(Folio.extend({ totals: Totals })),
    }),
  )
  .handler(async ({ input, context: { tx } }) => {
    const [row] = await tx
      .select(listed)
      .from(folios)
      .leftJoin(reservations, eq(reservations.id, folios.reservationId))
      .leftJoin(customers, eq(customers.customerId, PAYER))
      .where(eq(folios.id, input.id));

    const folio = found(row, 'folio');

    const payments = await tx
      .select(paymentColumns)
      .from(folioPayments)
      .where(eq(folioPayments.folioId, input.id))
      .orderBy(asc(folioPayments.createdAt), asc(folioPayments.id));

    return {
      ...folio,
      totals: await totalOf(tx, input.id),
      items: await tx
        .select({ ...itemColumns, checkId: checks.id, checkNumber: checks.number })
        .from(folioItems)
        .leftJoin(
          checkLines,
          and(
            eq(folioItems.sourceType, SYSTEM_SOURCES.checkLine),
            eq(checkLines.id, sql`split_part(${folioItems.sourceId}, ':part:', 1)`),
          ),
        )
        .leftJoin(
          checks,
          or(
            eq(checks.id, checkLines.checkId),
            and(
              eq(folioItems.sourceType, SYSTEM_SOURCES.discount),
              eq(checks.id, sql`split_part(${folioItems.sourceId}, ':part:', 1)`),
            ),
          ),
        )
        .where(eq(folioItems.folioId, input.id))
        .orderBy(asc(folioItems.serviceDate), asc(folioItems.createdAt), asc(folioItems.id)),
      payments: payments.map((payment) => ({
        ...payment,
        receiptable: receiptable(payment, folio),
      })),
      stayFolios: folio.reservationId
        ? await withTotals(tx, await stayFolios(tx, folio.reservationId))
        : [],
    };
  });

const setClosed = writes(PERMISSIONS.folioClose)
  .use(ofRecord('folio'))
  .route({
    summary:
      'Close a settled folio (zero balance, no open orders) and void its pending invoices, or reopen it',
  })
  .input(Within.extend({ id: Id, closed: z.boolean() }))
  .output(Folio)
  .handler(async ({ input, context: { tx, member } }) => {
    const folio = await lockFolio(tx, input.id);
    const { balance } = await totalOf(tx, folio.id);

    if (input.closed && balance !== 0) {
      throw fail('BALANCE_DUE', `Folio ${folio.number} is not settled: its balance must be zero`, {
        balance,
        folioId: folio.id,
      });
    }

    // An open order is charged to this folio when staff mark it done: it stays open for it.
    if (input.closed && folio.reservationId) {
      const [stay] = await tx
        .select({ id: reservations.id, number: reservations.number })
        .from(reservations)
        .where(eq(reservations.id, folio.reservationId));

      await assertNoOpenOrders(tx, found(stay, 'reservation'));
    }

    const [saved] = await tx
      .update(folios)
      .set({
        status: input.closed ? 'closed' : 'open',
        closedAt: input.closed ? new Date() : null,
        closedBy: input.closed ? member.userId : null,
      })
      .where(eq(folios.id, folio.id))
      .returning(folioColumns);

    if (input.closed) await voidPendingInvoices(tx, member.orgId, folio.id);

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: input.closed ? 'pms.folio.closed' : 'pms.folio.reopened',
      targetType: 'folio',
      targetId: folio.id,
      targetLabel: folio.number,
      changes: { balance },
    });

    return found(saved, 'folio');
  });

export const folioProcedures = {
  list,
  get,
  setClosed,
  ...chargeProcedures,
  ...splitProcedures,
};
