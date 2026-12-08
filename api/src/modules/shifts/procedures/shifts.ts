import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, desc, eq, getTableColumns, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, uniqueViolation } from '#/db/client.ts';
import { folioPayments } from '#/db/schema/folios.ts';
import { properties } from '#/db/schema/property.ts';
import { cashDrawers, drawerMovements, drawerShifts, shiftPeriods } from '#/db/schema/shifts.ts';
import { fail, found } from '#/lib/errors.ts';
import { Day, Id, Money, Short } from '#/lib/validation.ts';
import { needs, reads, writes } from '#/orpc.ts';
import { inProperty, ofRecord } from '#/modules/access/scope.ts';
import { settingsFor } from '#/modules/settings/services/settings.ts';
import { Movement, Shift } from '../models/model.ts';
import { announceCashMoved, announceClosed, announceOpened } from '../services/announce.ts';
import {
  addMovement,
  describeShifts,
  type DrawerShiftRow,
  periodAt,
  shiftTotals,
  expectedCash,
  leftInDrawers,
} from '../services/shifts.ts';

const Reason = Short.optional();

const describeOne = async (tx: Tx, shift: DrawerShiftRow) => {
  const [described] = await describeShifts(tx, [shift]);

  return found(described, 'shift');
};

/** The shift by id, locked for a change; the holder's own, or any for a supervisor. */
const shiftFor = async (tx: Tx, member: PluginMember, id: string, what: string) => {
  const [shift] = await tx.select().from(drawerShifts).where(eq(drawerShifts.id, id)).for('update');
  const row = found(shift, 'shift');

  if (row.holderId !== member.userId) needs(member, PERMISSIONS.shiftManage, what);

  return row;
};

const heldShift = (error: unknown): never => {
  const constraint = uniqueViolation(error);

  if (constraint === 'pms_drawer_shifts_open_drawer_key') {
    throw fail('DRAWER_TAKEN', 'Someone holds this drawer: they close their shift first');
  }

  if (constraint === 'pms_drawer_shifts_open_holder_key') {
    throw fail('SHIFT_OPEN', 'Close your open shift first');
  }

  throw error;
};

const currentShift = reads(PERMISSIONS.shiftWork)
  .use(inProperty())
  .route({ summary: 'The shift you hold at a property, with its takings, or null' })
  .input(z.object({ propertyId: Id }))
  .output(Shift.nullable())
  .handler(async ({ input, context: { tx, member } }) => {
    const [shift] = await tx
      .select()
      .from(drawerShifts)
      .where(
        and(
          eq(drawerShifts.holderId, member.userId),
          eq(drawerShifts.propertyId, input.propertyId),
          isNull(drawerShifts.closedAt),
        ),
      );

    return shift ? describeOne(tx, shift) : null;
  });

const openShift = writes(PERMISSIONS.shiftWork)
  .use(inProperty())
  .route({
    summary:
      'Take a cash drawer for your shift, with the cash you count in it. A count that differs from what the last shift left needs a reason.',
  })
  .input(z.object({ propertyId: Id, drawerId: Id, counted: Money, reason: Reason }))
  .output(Shift)
  .handler(async ({ input, context: { tx, member } }) => {
    const { cashShifts } = await settingsFor(tx, input.propertyId);

    if (!cashShifts) throw fail('SHIFTS_OFF', 'This property does not use cash shifts');

    const [drawer] = await tx
      .select({ active: cashDrawers.active })
      .from(cashDrawers)
      .where(and(eq(cashDrawers.id, input.drawerId), eq(cashDrawers.propertyId, input.propertyId)));

    if (!found(drawer, 'cash_drawer').active) {
      throw fail('DRAWER_OFF', 'This drawer is turned off');
    }

    const expected = (await leftInDrawers(tx, [input.drawerId]))(input.drawerId);
    const reason = input.reason ?? '';

    if (input.counted !== expected && reason === '') {
      throw fail('REASON_REQUIRED', 'Say why the drawer holds another amount than was left');
    }

    const [property] = await tx
      .select({ timezone: properties.timezone })
      .from(properties)
      .where(eq(properties.id, input.propertyId));

    const periods = await tx
      .select()
      .from(shiftPeriods)
      .where(eq(shiftPeriods.propertyId, input.propertyId))
      .orderBy(asc(shiftPeriods.sort));

    const now = new Date();
    const period = periodAt(periods, found(property, 'property').timezone, now);

    const [shift] = await tx
      .insert(drawerShifts)
      .values({
        orgId: member.orgId,
        propertyId: input.propertyId,
        drawerId: input.drawerId,
        holderId: member.userId,
        openedAt: now,
        periodName: period?.name ?? null,
        periodEndsAt: period?.endsAt ?? null,
        openingExpected: expected,
        openingCounted: input.counted,
        openingReason: reason,
      })
      .returning()
      .catch(heldShift);

    const opened = await describeOne(tx, found(shift, 'shift'));
    await announceOpened(tx, member, opened);

    return opened;
  });

const moveCash = writes(PERMISSIONS.shiftWork)
  .use(ofRecord('shift', 'shiftId'))
  .route({
    summary:
      'Put cash into the drawer or take it out during your shift: a change float, a supplier paid from it.',
  })
  .input(
    z.object({
      shiftId: Id,
      direction: z.enum(['in', 'out']),
      amount: Money.min(1),
      note: Short.min(1),
    }),
  )
  .output(Shift)
  .handler(async ({ input, context: { tx, member } }) => {
    const [shift] = await tx
      .select()
      .from(drawerShifts)
      .where(eq(drawerShifts.id, input.shiftId))
      .for('update');

    const row = found(shift, 'shift');

    if (row.holderId !== member.userId) {
      throw fail('NOT_HOLDER', 'Only the member holding the drawer moves its cash');
    }

    if (row.closedAt) throw fail('SHIFT_CLOSED', 'This shift is closed');

    const cash = expectedCash(row, (await shiftTotals(tx, [row.id]))(row.id));

    if (input.direction === 'out' && input.amount > cash) {
      throw fail('NOT_ENOUGH_CASH', 'The drawer does not hold that much cash', { cash });
    }

    await addMovement(tx, member, row, {
      kind: input.direction === 'in' ? 'cash_in' : 'cash_out',
      method: 'cash',
      amount: input.direction === 'in' ? input.amount : -input.amount,
      note: input.note,
    });

    const moved = await describeOne(tx, row);
    await announceCashMoved(tx, member, moved, {
      direction: input.direction,
      amount: input.amount,
      note: input.note,
    });

    return moved;
  });

const closeShift = writes(PERMISSIONS.shiftWork)
  .use(ofRecord('shift', 'shiftId'))
  .route({
    summary:
      'Close a shift with the cash counted and what stays in the drawer for the next one. A supervisor closing another member’s shift says why.',
  })
  .input(
    z
      .object({ shiftId: Id, counted: Money, leftInDrawer: Money, reason: Reason })
      .refine((input) => input.leftInDrawer <= input.counted, {
        message: 'The drawer cannot keep more than was counted',
        path: ['leftInDrawer'],
      }),
  )
  .output(Shift)
  .handler(async ({ input, context: { tx, member } }) => {
    const shift = await shiftFor(tx, member, input.shiftId, 'close another member’s shift');
    const reason = input.reason ?? '';

    if (shift.closedAt) throw fail('SHIFT_CLOSED', 'This shift is closed');

    if (shift.holderId !== member.userId && reason === '') {
      throw fail('REASON_REQUIRED', 'Say why you close another member’s shift');
    }

    const expected = expectedCash(shift, (await shiftTotals(tx, [shift.id]))(shift.id));

    if (input.counted !== expected && reason === '') {
      throw fail('REASON_REQUIRED', 'Say why the count differs from the cash expected');
    }

    const [closed] = await tx
      .update(drawerShifts)
      .set({
        closedAt: new Date(),
        closedBy: member.userId,
        closingExpected: expected,
        closingCounted: input.counted,
        closingReason: reason,
        leftInDrawer: input.leftInDrawer,
      })
      .where(eq(drawerShifts.id, shift.id))
      .returning();

    const described = await describeOne(tx, found(closed, 'shift'));
    await announceClosed(tx, member, described);

    return described;
  });

const listShifts = reads(PERMISSIONS.shiftWork)
  .use(inProperty())
  .route({
    summary:
      'List the shifts opened between two local dates, newest first. Without shift supervision, only your own.',
  })
  .input(
    z.object({
      propertyId: Id,
      from: Day,
      to: Day,
      drawerId: Id.optional(),
      holderId: Id.optional(),
    }),
  )
  .output(z.object({ items: z.array(Shift) }))
  .handler(async ({ input, context: { tx, member } }) => {
    const holderId = member.can(PERMISSIONS.shiftManage) ? input.holderId : member.userId;
    const openedOn = sql`(${drawerShifts.openedAt} at time zone ${properties.timezone})::date`;

    const rows = await tx
      .select({ shift: drawerShifts })
      .from(drawerShifts)
      .innerJoin(properties, eq(properties.id, drawerShifts.propertyId))
      .where(
        and(
          eq(drawerShifts.propertyId, input.propertyId),
          sql`${openedOn} between ${input.from} and ${input.to}`,
          input.drawerId === undefined ? undefined : eq(drawerShifts.drawerId, input.drawerId),
          holderId === undefined ? undefined : eq(drawerShifts.holderId, holderId),
        ),
      )
      .orderBy(desc(drawerShifts.openedAt));

    return {
      items: await describeShifts(
        tx,
        rows.map((row) => row.shift),
      ),
    };
  });

const getShift = reads(PERMISSIONS.shiftWork)
  .use(ofRecord('shift'))
  .route({ summary: 'A shift with each payment, refund and cash movement on it' })
  .input(z.object({ id: Id }))
  .output(Shift.extend({ movements: z.array(Movement) }))
  .handler(async ({ input, context: { tx, member } }) => {
    const [shift] = await tx.select().from(drawerShifts).where(eq(drawerShifts.id, input.id));
    const row = found(shift, 'shift');

    if (row.holderId !== member.userId) {
      needs(member, PERMISSIONS.shiftManage, 'see another member’s shift');
    }

    const movements = await tx
      .select({ ...getTableColumns(drawerMovements), folioId: folioPayments.folioId })
      .from(drawerMovements)
      .leftJoin(folioPayments, eq(folioPayments.id, drawerMovements.paymentId))
      .where(eq(drawerMovements.shiftId, row.id))
      .orderBy(asc(drawerMovements.createdAt));

    return { ...(await describeOne(tx, row)), movements };
  });

export const shiftProcedures = {
  current: currentShift,
  open: openShift,
  cash: moveCash,
  close: closeShift,
  list: listShifts,
  get: getShift,
};
