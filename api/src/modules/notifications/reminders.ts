import { and, asc, count, desc, eq, gt, inArray, isNotNull, isNull, lt, lte } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { housekeepingTasks } from '#/db/schema/operations.ts';
import { properties, rooms, roomTypes } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { addDays, timeIn, todayIn } from '#/lib/dates.ts';
import { inOrder } from '#/lib/sequence.ts';
import { rulesFor } from '../properties/properties.ts';
import { stayLine } from './facts.ts';
import { said } from './words.ts';
import type { GuestRule } from './guestRules.ts';
import { type GuestNote, sendGuestNote } from './guests.ts';
import type { NoticeKey, NoticeRule } from './notices.ts';
import { savedGuestRules, savedRules } from './queue.ts';
import { type Due, sendDue } from './send.ts';

const BRIEF = ['07:00', '10:00'] as const;
const NOT_ARRIVED = ['20:00', '23:00'] as const;
const GUEST = ['10:00', '14:00'] as const;
const DAY_MS = 24 * 60 * 60 * 1000;
const OPEN_TASKS = ['open', 'in_progress'] as const;
const MOST = 50;
const GUESTS_AT_ONCE = 500;
const FRONT_DESK = '/pms/front-desk';

type Property = typeof properties.$inferSelect;

interface Place {
  tx: Tx;
  property: Property;
  checkInTime: string;
  checkOutTime: string;
  day: string;
  time: string;
  now: Date;
  rules: Map<NoticeKey, NoticeRule>;
}

const within = (time: string, [from, to]: readonly [string, string]) => from <= time && time < to;

const numbers = (rows: { number: string }[]) =>
  rows
    .slice(0, MOST)
    .map((row) => row.number)
    .join(', ');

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
  if (!within(place.time, BRIEF) || !isOn(place, 'pms.reminder.today')) return [];

  const { tx, property, day } = place;

  const ofProperty = eq(reservations.propertyId, property.id);

  const arrivals = await countOf(
    tx
      .select({ value: count() })
      .from(reservations)
      .where(and(ofProperty, lte(reservations.checkIn, day), eq(reservations.status, 'confirmed'))),
  );

  const departures = await countOf(
    tx
      .select({ value: count() })
      .from(reservations)
      .where(
        and(ofProperty, lte(reservations.checkOut, day), eq(reservations.status, 'checked_in')),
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
      ...said(
        '{{property}} today: arrivals {{arrivals}}, departures {{departures}}',
        { property: property.name, arrivals, departures, toClean },
        'Rooms to clean: {{toClean}}',
      ),
      entity: { entityType: 'property', entityId: property.id },
      link: FRONT_DESK,
      dedupeKey: `pms.reminder.today:${property.id}:${day}`,
    },
    [],
  );
};

const howMany = (rows: unknown[]) => (rows.length > MOST ? `${MOST}+` : rows.length);

const notArrived = async (place: Place): Promise<Due[]> => {
  if (!within(place.time, NOT_ARRIVED) || !isOn(place, 'pms.reminder.not_arrived')) return [];

  const rows = await place.tx
    .select({ id: reservations.id, number: reservations.number })
    .from(reservations)
    .where(
      and(
        eq(reservations.propertyId, place.property.id),
        eq(reservations.status, 'confirmed'),
        lte(reservations.checkIn, place.day),
      ),
    )
    .orderBy(asc(reservations.number))
    .limit(MOST + 1);

  const [first] = rows;

  if (!first) return [];

  return teamDue(
    place,
    'pms.reminder.not_arrived',
    {
      ...said('{{property}}: not arrived yet, {{guests}}', {
        property: place.property.name,
        guests: howMany(rows),
      }),
      body: numbers(rows),
      entity: { entityType: 'reservation', entityId: first.id },
      link: FRONT_DESK,
      dedupeKey: `pms.reminder.not_arrived:${place.property.id}:${place.day}`,
    },
    [],
  );
};

const lateCheckOut = async (place: Place): Promise<Due[]> => {
  if (place.time <= place.checkOutTime || !isOn(place, 'pms.reminder.late_checkout')) return [];

  const rows = await place.tx
    .select({ id: reservations.id, number: reservations.number })
    .from(reservations)
    .where(
      and(
        eq(reservations.propertyId, place.property.id),
        eq(reservations.status, 'checked_in'),
        lte(reservations.checkOut, place.day),
      ),
    )
    .orderBy(desc(reservations.checkOut), asc(reservations.number))
    .limit(MOST + 1);

  const [first] = rows;

  if (!first) return [];

  return teamDue(
    place,
    'pms.reminder.late_checkout',
    {
      ...said('{{property}}: past check-out ({{time}}), {{guests}}', {
        property: place.property.name,
        time: place.checkOutTime,
        guests: howMany(rows),
      }),
      body: numbers(rows),
      entity: { entityType: 'reservation', entityId: first.id },
      link: FRONT_DESK,
      dedupeKey: `pms.reminder.late_checkout:${place.property.id}:${place.day}`,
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
      dueAt: housekeepingTasks.dueAt,
      room: rooms.number,
    })
    .from(housekeepingTasks)
    .innerJoin(rooms, eq(rooms.id, housekeepingTasks.roomId))
    .where(
      and(
        eq(housekeepingTasks.propertyId, place.property.id),
        inArray(housekeepingTasks.status, OPEN_TASKS),
        lt(housekeepingTasks.dueAt, place.now),
        gt(housekeepingTasks.dueAt, new Date(place.now.getTime() - DAY_MS)),
      ),
    )
    .orderBy(desc(housekeepingTasks.dueAt))
    .limit(MOST);

  return tasks.flatMap((task) =>
    teamDue(
      place,
      'pms.reminder.cleaning_overdue',
      {
        ...said('Cleaning overdue: room {{room}}', { room: task.room }),
        body: place.property.name,
        entity: { entityType: 'housekeeping_task', entityId: task.id },
        dedupeKey: `pms.reminder.cleaning_overdue:${task.id}:${task.dueAt?.toISOString()}`,
      },
      task.assigneeId ? [task.assigneeId] : [],
    ),
  );
};

const arrivingTomorrow = async (place: Place, rule: GuestRule): Promise<GuestNote[]> => {
  if (!within(place.time, GUEST)) return [];

  const rows = await place.tx
    .select({
      id: reservations.id,
      number: reservations.number,
      checkIn: reservations.checkIn,
      checkOut: reservations.checkOut,
      customerId: reservations.customerId,
      roomType: roomTypes.name,
    })
    .from(reservations)
    .innerJoin(roomTypes, eq(roomTypes.id, reservations.roomTypeId))
    .where(
      and(
        eq(reservations.propertyId, place.property.id),
        eq(reservations.status, 'confirmed'),
        eq(reservations.checkIn, addDays(place.day, 1)),
        isNotNull(reservations.customerId),
      ),
    )
    .orderBy(asc(reservations.number))
    .limit(GUESTS_AT_ONCE);

  return rows.flatMap((row) =>
    row.customerId
      ? [
          {
            key: 'pms.guest.arriving' as const,
            dedupeKey: `pms.guest.arriving:${row.id}:${row.checkIn}`,
            rule,
            customerId: row.customerId,
            reservationId: row.id,
            title: `${place.property.name}: see you tomorrow, booking ${row.number}`,
            body: `${stayLine({ ...row, property: place.property.name })} · Check-in from ${place.checkInTime}`,
          },
        ]
      : [],
  );
};

const dueNow = (orgId: string, now: Date) =>
  withOrg(orgId, async (tx) => {
    const rules = new Map((await savedRules(tx)).map((rule) => [rule.notice, rule]));

    const guestRule = (await savedGuestRules(tx)).find(
      (rule) => rule.message === 'pms.guest.arriving' && rule.on,
    );

    const open = await tx.select().from(properties).where(isNull(properties.archivedAt));
    const team: Due[] = [];
    const guests: GuestNote[] = [];

    await inOrder(open, async (property) => {
      const { checkInTime, checkOutTime } = await rulesFor(tx, { orgId }, property);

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
