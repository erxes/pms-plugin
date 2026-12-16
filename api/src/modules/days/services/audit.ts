import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, isNull } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { dayCloses } from '#/db/schema/dayCloses.ts';
import { addDays, todayIn } from '#/lib/dates.ts';
import { fail } from '#/lib/errors.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { settingsFor } from '#/modules/settings/services/settings.ts';
import { checksOf } from './checks.ts';
import { closeDay, closedThrough, figuresOf, lastClosable, reopenedAfter } from './close.ts';

const windowFor = async (tx: Tx, propertyId: string, timezone: string, closesAt: string) => {
  const through = await closedThrough(tx, propertyId);
  const now = new Date();
  const last = lastClosable(timezone, closesAt, now);

  const next = through
    ? addDays(through, 1)
    : ((await reopenedAfter(tx, propertyId, null)) ?? last);

  return {
    closedThrough: through,
    lastClosable: last,
    nextDay: next,
    today: todayIn(timezone, now),
  };
};

const liveClose = async (tx: Tx, propertyId: string, day: string) => {
  const [close] = await tx
    .select()
    .from(dayCloses)
    .where(
      and(
        eq(dayCloses.propertyId, propertyId),
        eq(dayCloses.day, day),
        isNull(dayCloses.reopenedAt),
      ),
    );

  return close;
};

/**
 * A day as the night audit sees it: whether it is closed, its figures (as kept at the close, or
 * as they stand while it is open) and what still stands open at its end.
 */
export const auditOf = async (tx: Tx, propertyId: string, asked?: string) => {
  const property = await loadProperty(tx, propertyId);
  const rules = await settingsFor(tx, property.id);
  const window = await windowFor(tx, property.id, property.timezone, rules.dayClosesAt);

  const day =
    asked ??
    (window.nextDay <= window.lastClosable
      ? window.nextDay
      : (window.closedThrough ?? window.lastClosable));

  const close = await liveClose(tx, property.id, day);

  return {
    currency: property.currency,
    day,
    ...window,
    dayClosesAt: rules.dayClosesAt,
    autoNoShow: rules.autoNoShow,
    close: close ?? null,
    figures: close ?? (await figuresOf(tx, property, day, rules)),
    checks: await checksOf(tx, { propertyId: property.id, timezone: property.timezone, day }),
  };
};

/**
 * Runs the night audit: closes the day after the last closed one, once it has ended and every
 * cash shift open in it is closed. The member is kept as the one who closed it.
 */
export const closeByHand = async (
  tx: Tx,
  member: PluginMember,
  propertyId: string,
  day: string,
) => {
  const property = await loadProperty(tx, propertyId, 'update');
  const rules = await settingsFor(tx, property.id);

  const {
    closedThrough: through,
    nextDay: next,
    lastClosable: last,
  } = await windowFor(tx, propertyId, property.timezone, rules.dayClosesAt);

  if (day !== next || day > last) {
    throw fail('DAY_CLOSED', `Only ${next} can be closed, once it has ended`, {
      closedThrough: through,
    });
  }

  const checks = await checksOf(tx, { propertyId, timezone: property.timezone, day });
  const shifts = checks.find((check) => check.blocks && check.count > 0);

  if (shifts) {
    throw fail('SHIFTS_IN_USE', 'Close the cash shifts open in the day first', {
      drawers: shifts.items.map((item) => item.label),
    });
  }

  const closed = await closeDay(tx, member.orgId, property, day, rules, member.userId);

  if (!closed) throw fail('DAY_CLOSED', `${day} is closed already`, { closedThrough: day });

  return closed;
};

/**
 * Reopens the latest closed day so its charges can change again, with the member's reason. The
 * hourly close leaves it open: a member closes it again by running the night audit.
 */
export const reopenDay = async (
  tx: Tx,
  member: PluginMember,
  { propertyId, day, reason }: { propertyId: string; day: string; reason: string },
) => {
  await loadProperty(tx, propertyId, 'update');
  const through = await closedThrough(tx, propertyId);

  if (!through || day !== through) {
    throw fail('DAY_CLOSED', `Only the latest closed day, ${through}, can be reopened`, {
      closedThrough: through,
    });
  }

  const [reopened] = await tx
    .update(dayCloses)
    .set({ reopenedAt: new Date(), reopenedBy: member.userId, reopenReason: reason })
    .where(
      and(
        eq(dayCloses.propertyId, propertyId),
        eq(dayCloses.day, day),
        isNull(dayCloses.reopenedAt),
      ),
    )
    .returning();

  if (!reopened) throw fail('DAY_CLOSED', `${day} is not closed`, { closedThrough: through });

  return reopened;
};
