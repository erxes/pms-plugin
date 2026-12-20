import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { properties } from '#/db/schema/property.ts';
import type { ForeignCount } from '#/db/schema/shifts.ts';
import { found } from '#/lib/errors.ts';
import { majorAmount } from '#/lib/money.ts';
import type { Shift } from '../models/model.ts';
import { summary } from '#/manifest/summaries.ts';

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

/** Each foreign count in words for the timeline: "USD 90 counted, 100 expected". */
const foreignLine = (counts: ForeignCount[], at: 'opening' | 'closing') =>
  counts
    .map((count) => {
      const counted = (at === 'opening' ? count.openingCounted : count.closingCounted) ?? 0;
      const expected = (at === 'opening' ? count.openingExpected : count.closingExpected) ?? 0;

      return `${count.currency} ${majorAmount(counted, count.currency)} counted, ${majorAmount(expected, count.currency)} expected`;
    })
    .join('; ');

export const announceOpened = async (tx: Tx, member: PluginMember, shift: DescribedShift) => {
  const { event, payload } = await base(tx, member, shift);

  await publishEvent(tx, {
    ...event,
    type: 'pms.cash_shift.opened',
    summary: summary('Shift opened on {{drawer}}', { drawer: shift.drawerName }),
    payload: {
      ...payload,
      expected: shift.openingExpected,
      counted: shift.openingCounted,
      difference: shift.openingCounted - shift.openingExpected,
      foreign: foreignLine(shift.foreignCounts, 'opening'),
      reason: shift.openingReason,
    },
  });
};

export const announceCashMoved = async (
  tx: Tx,
  member: PluginMember,
  shift: DescribedShift,
  move: { direction: 'in' | 'out'; currency?: string; amount: number; note: string },
) => {
  const { event, payload } = await base(tx, member, shift);

  await publishEvent(tx, {
    ...event,
    type: 'pms.cash_shift.cash_moved',
    summary: summary(
      move.direction === 'in' ? 'Cash put into {{drawer}}' : 'Cash taken out of {{drawer}}',
      { drawer: shift.drawerName },
    ),
    payload: { ...payload, ...move, currency: move.currency ?? payload.currency },
  });
};

export const announceClosed = async (tx: Tx, member: PluginMember, shift: DescribedShift) => {
  const { event, payload } = await base(tx, member, shift);
  const expected = shift.closingExpected ?? 0;
  const counted = shift.closingCounted ?? 0;

  await publishEvent(tx, {
    ...event,
    type: 'pms.cash_shift.closed',
    summary: summary('Shift closed on {{drawer}}', { drawer: shift.drawerName }),
    payload: {
      ...payload,
      expected,
      counted,
      difference: counted - expected,
      foreign: foreignLine(shift.foreignCounts, 'closing'),
      leftInDrawer: shift.leftInDrawer ?? 0,
      reason: shift.closingReason,
      holderId: shift.holderId,
    },
  });
};
