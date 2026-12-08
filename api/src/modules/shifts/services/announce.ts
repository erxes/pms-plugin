import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { properties } from '#/db/schema/property.ts';
import { found } from '#/lib/errors.ts';
import type { Shift } from '../models/model.ts';

type DescribedShift = z.infer<typeof Shift>;

/** What every event on a shift's timeline says: which shift, drawer and currency. */
const base = async (tx: Tx, member: PluginMember, shift: DescribedShift) => {
  const [property] = await tx
    .select({ currency: properties.currency })
    .from(properties)
    .where(eq(properties.id, shift.propertyId));

  return {
    event: {
      orgId: member.orgId,
      propertyId: shift.propertyId,
      entityType: 'cash_shift' as const,
      entityId: shift.id,
      actorUserId: member.userId,
    },
    payload: {
      shiftId: shift.id,
      drawer: shift.drawerName,
      currency: found(property, 'property').currency,
    },
  };
};

export const announceOpened = async (tx: Tx, member: PluginMember, shift: DescribedShift) => {
  const { event, payload } = await base(tx, member, shift);

  await publishEvent(tx, {
    ...event,
    type: 'pms.cash_shift.opened',
    summary: `Shift opened on ${shift.drawerName}`,
    payload: {
      ...payload,
      expected: shift.openingExpected,
      counted: shift.openingCounted,
      difference: shift.openingCounted - shift.openingExpected,
      reason: shift.openingReason,
    },
  });
};

export const announceCashMoved = async (
  tx: Tx,
  member: PluginMember,
  shift: DescribedShift,
  move: { direction: 'in' | 'out'; amount: number; note: string },
) => {
  const { event, payload } = await base(tx, member, shift);

  await publishEvent(tx, {
    ...event,
    type: 'pms.cash_shift.cash_moved',
    summary: `Cash ${move.direction === 'in' ? 'put into' : 'taken out of'} ${shift.drawerName}`,
    payload: { ...payload, ...move },
  });
};

export const announceClosed = async (tx: Tx, member: PluginMember, shift: DescribedShift) => {
  const { event, payload } = await base(tx, member, shift);
  const expected = shift.closingExpected ?? 0;
  const counted = shift.closingCounted ?? 0;

  await publishEvent(tx, {
    ...event,
    type: 'pms.cash_shift.closed',
    summary: `Shift closed on ${shift.drawerName}`,
    payload: {
      ...payload,
      expected,
      counted,
      difference: counted - expected,
      leftInDrawer: shift.leftInDrawer ?? 0,
      reason: shift.closingReason,
      holderId: shift.holderId,
    },
  });
};
