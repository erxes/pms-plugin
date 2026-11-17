import { and, asc, count, eq, inArray, isNotNull, isNull, lt, lte } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { housekeepingTasks } from '#/db/schema/operations.ts';
import { properties, rooms } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { addDays, timeIn, todayIn } from '#/lib/dates.ts';
import { inOrder } from '#/lib/sequence.ts';
import { rulesFor } from '../properties/properties.ts';
import { reservationFacts, stayLine } from './facts.ts';
import type { GuestRule } from './guestRules.ts';
import { type GuestNote, sendGuestNote } from './guests.ts';
import type { NoticeKey, NoticeRule } from './notices.ts';
import { savedGuestRules, savedRules } from './queue.ts';
import { type Due, sendDue } from './send.ts';

const BRIEF_AT = '07:00';
const NOT_ARRIVED_AT = '20:00';
const GUEST_AT = '10:00';
const OPEN_TASKS = ['open', 'in_progress'] as const;
const MOST = 50;
const FRONT_DESK = '/pms/front-desk';

type Property = typeof properties.$inferSelect;

interface Place {
  tx: Tx;
  orgId: string;
  property: Property;
  day: string;
  time: string;
  now: Date;
  rules: Map<NoticeKey, NoticeRule>;
}

const plural = (amount: number, word: string) => `${amount} ${word}${amount === 1 ? '' : 's'}`;

const numbers = (rows: { number: string }[]) => rows.map((row) => row.number).join(', ');

const teamDue = (place: Place, notice: NoticeKey, message: Due['message'], people: string[]) => {
  const rule = place.rules.get(notice);

  return rule?.on ? [{ notice, rule, message, people: rule.responsible ? people : [] }] : [];
};

const isOn = (place: Place, notice: NoticeKey) => place.rules.get(notice)?.on === true;

const countOf = async (rows: PromiseLike<{ value: number }[]>) => {
  const [row] = await rows;

  return row?.value ?? 0;
};

const brief = async (place: Place): Promise<Due[]> => {
  if (place.time < BRIEF_AT || !isOn(place, 'pms.reminder.today')) return [];

  const { tx, property, day } = place;

  const ofProperty = eq(reservations.propertyId, property.id);

  const arrivals = await countOf(
    tx
      .select({ value: count() })
      .from(reservations)
      .where(and(ofProperty, eq(reservations.checkIn, day), eq(reservations.status, 'confirmed'))),
  );

  const departures = await countOf(
    tx
      .select({ value: count() })
      .from(reservations)
      .where(
        and(ofProperty, eq(reservations.checkOut, day), eq(reservations.status, 'checked_in')),
      ),
  );

  const toClean = await countOf(
    tx
      .select({ value: count() })
      .from(housekeepingTasks)
      .where(
        and(
          eq(housekeepingTasks.propertyId, property.id),
          inArray(housekeepingTasks.status, OPEN_TASKS),
        ),
      ),
  );

  if (!arrivals && !departures && !toClean) return [];

  return teamDue(
    place,
    'pms.reminder.today',
    {
      title: `${property.name} today: ${plural(arrivals, 'arrival')}, ${plural(departures, 'departure')}`,
      body: `${plural(toClean, 'room')} to clean`,
      entity: { entityType: 'property', entityId: property.id },
      link: FRONT_DESK,
      dedupeKey: `pms.reminder.today:${property.id}:${day}`,
    },
    [],
  );
};

const stillHere = async (place: Place, notice: NoticeKey, after: string) => {
  if (place.time <= after || !isOn(place, notice)) return [];

  const waiting = notice === 'pms.reminder.not_arrived';

  return place.tx
    .select({ id: reservations.id, number: reservations.number })
    .from(reservations)
    .where(
      and(
        eq(reservations.propertyId, place.property.id),
        waiting
          ? and(eq(reservations.status, 'confirmed'), lte(reservations.checkIn, place.day))
          : and(eq(reservations.status, 'checked_in'), lte(reservations.checkOut, place.day)),
      ),
    )
    .orderBy(asc(reservations.number))
    .limit(MOST);
};

const notArrived = async (place: Place): Promise<Due[]> => {
  const rows = await stillHere(place, 'pms.reminder.not_arrived', NOT_ARRIVED_AT);
  const [first] = rows;

  if (!first) return [];

  return teamDue(
    place,
    'pms.reminder.not_arrived',
    {
      title: `${place.property.name}: ${plural(rows.length, 'guest')} not arrived yet`,
      body: numbers(rows),
      entity: { entityType: 'reservation', entityId: first.id },
      link: FRONT_DESK,
      dedupeKey: `pms.reminder.not_arrived:${place.property.id}:${place.day}`,
    },
    [],
  );
};

const lateCheckOut = async (place: Place): Promise<Due[]> => {
  const { checkOutTime } = await rulesFor(place.tx, place, place.property);
  const rows = await stillHere(place, 'pms.reminder.late_checkout', checkOutTime);
  const [first] = rows;

  if (!first) return [];

  return teamDue(
    place,
    'pms.reminder.late_checkout',
    {
      title: `${place.property.name}: ${plural(rows.length, 'guest')} past check-out (${checkOutTime})`,
      body: numbers(rows),
      entity: { entityType: 'reservation', entityId: first.id },
      link: FRONT_DESK,
      dedupeKey: `pms.reminder.late_checkout:${place.property.id}:${place.day}:${rows.map((row) => row.id).join(',')}`,
    },
    [],
  );
};

const cleaningOverdue = async (place: Place): Promise<Due[]> => {
  if (!isOn(place, 'pms.reminder.cleaning_overdue')) return [];

  const tasks = await place.tx
    .select({
      id: housekeepingTasks.id,
      assigneeId: housekeepingTasks.assigneeId,
      room: rooms.number,
    })
    .from(housekeepingTasks)
    .innerJoin(rooms, eq(rooms.id, housekeepingTasks.roomId))
    .where(
      and(
        eq(housekeepingTasks.propertyId, place.property.id),
        inArray(housekeepingTasks.status, OPEN_TASKS),
        lt(housekeepingTasks.dueAt, place.now),
      ),
    )
    .limit(MOST);

  return tasks.flatMap((task) =>
    teamDue(
      place,
      'pms.reminder.cleaning_overdue',
      {
        title: `Cleaning overdue: room ${task.room}`,
        body: place.property.name,
        entity: { entityType: 'housekeeping_task', entityId: task.id },
        dedupeKey: `pms.reminder.cleaning_overdue:${task.id}`,
      },
      task.assigneeId ? [task.assigneeId] : [],
    ),
  );
};

const arrivingTomorrow = async (place: Place, rule: GuestRule): Promise<GuestNote[]> => {
  if (place.time < GUEST_AT) return [];

  const { checkInTime } = await rulesFor(place.tx, place, place.property);

  const rows = await place.tx
    .select({ id: reservations.id })
    .from(reservations)
    .where(
      and(
        eq(reservations.propertyId, place.property.id),
        eq(reservations.status, 'confirmed'),
        eq(reservations.checkIn, addDays(place.day, 1)),
        isNotNull(reservations.customerId),
      ),
    )
    .limit(500);

  const notes: GuestNote[] = [];

  await inOrder(rows, async ({ id }) => {
    const reservation = await reservationFacts(place.tx, id);

    if (!reservation?.customerId) return;

    notes.push({
      key: 'pms.guest.arriving',
      dedupeKey: `pms.guest.arriving:${id}:${reservation.checkIn}`,
      rule,
      customerId: reservation.customerId,
      reservationId: id,
      title: `${reservation.property}: see you tomorrow, booking ${reservation.number}`,
      body: `${stayLine(reservation)} · Check-in from ${checkInTime}`,
    });
  });

  return notes;
};

const dueToday = (orgId: string, now: Date) =>
  withOrg(orgId, async (tx) => {
    const rules = new Map((await savedRules(tx)).map((rule) => [rule.notice, rule]));

    const guestRule = (await savedGuestRules(tx)).find(
      (rule) => rule.message === 'pms.guest.arriving' && rule.on,
    );

    const open = await tx.select().from(properties).where(isNull(properties.archivedAt));
    const team: Due[] = [];
    const guests: GuestNote[] = [];

    await inOrder(open, async (property) => {
      const place: Place = {
        tx,
        orgId,
        property,
        now,
        rules,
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
  const { team, guests } = await dueToday(orgId, new Date());
  let sent = 0;

  const results = await Promise.allSettled([
    inOrder(team, async (item) => {
      sent += await sendDue(orgId, item, null);
    }),
    inOrder(guests, async (note) => {
      sent += await sendGuestNote(orgId, note);
    }),
  ]);

  const failed = results.find((result) => result.status === 'rejected');

  if (failed) throw failed.reason;

  return sent;
};
