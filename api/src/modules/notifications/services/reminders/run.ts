import { isNull } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { properties } from '#/db/schema/property.ts';
import { timeIn, todayIn } from '#/lib/dates.ts';
import { inOrder } from '#/lib/sequence.ts';
import { rulesFor } from '#/modules/properties/procedures/properties.ts';
import { type GuestNote, sendGuestNote } from '../guests.ts';
import { savedGuestRules, savedRules } from '../queue.ts';
import { type Due, sendDue } from '../send.ts';
import { arrivingTomorrow } from './guests.ts';
import type { Place } from './context.ts';
import { brief, cleaningOverdue, lateCheckOut, notArrived } from './team.ts';

const dueNow = (orgId: string, now: Date) =>
  withOrg(orgId, async (tx) => {
    const open = await tx.select().from(properties).where(isNull(properties.archivedAt));
    const team: Due[] = [];
    const guests: GuestNote[] = [];

    await inOrder(open, async (property) => {
      const { checkInTime, checkOutTime } = await rulesFor(tx, property);
      const rules = new Map((await savedRules(tx, property.id)).map((rule) => [rule.notice, rule]));

      const guestRule = (await savedGuestRules(tx, property.id)).find(
        (rule) => rule.message === 'pms.guest.arriving' && rule.on,
      );

      const place: Place = {
        tx,
        property,
        now,
        rules,
        checkInTime,
        checkOutTime,
        day: todayIn(property.timezone, now),
        time: timeIn(property.timezone, now),
      };

      team.push(
        ...(await brief(place)),
        ...(await notArrived(place)),
        ...(await lateCheckOut(place)),
        ...(await cleaningOverdue(place)),
      );

      if (guestRule) guests.push(...(await arrivingTomorrow(place, guestRule)));
    });

    return { team, guests };
  });

export const sendReminders = async (orgId: string) => {
  const { team, guests } = await dueNow(orgId, new Date());

  const sends = [
    ...team.map((item) => () => sendDue(orgId, item, null)),
    ...guests.map((note) => () => sendGuestNote(orgId, note)),
  ];

  const failures: unknown[] = [];
  let sent = 0;

  await inOrder(sends, async (send) => {
    try {
      sent += await send();
    } catch (error) {
      failures.push(error);
    }
  });

  if (failures.length) throw new AggregateError(failures, `${failures.length} reminders not sent`);

  return sent;
};
