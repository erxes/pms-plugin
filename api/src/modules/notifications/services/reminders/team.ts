import { and, asc, count, desc, eq, gt, inArray, lt, lte } from 'drizzle-orm';
import { housekeepingTasks } from '#/db/schema/operations.ts';
import { rooms } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import type { NoticeKey } from '#/modules/notifications/rules/notices.ts';
import type { Due } from '../send.ts';
import { said } from '#/modules/notifications/utils/words.ts';
import { type Place, within } from './context.ts';

const BRIEF = ['07:00', '10:00'] as const;
const NOT_ARRIVED = ['20:00', '23:00'] as const;
const DAY_MS = 24 * 60 * 60 * 1000;
const OPEN_TASKS = ['open', 'in_progress'] as const;
const MOST = 50;
const FRONT_DESK = '/pms/front-desk';

const numbers = (rows: { number: string }[]) =>
  rows
    .slice(0, MOST)
    .map((row) => row.number)
    .join(', ');

const teamDue = (place: Place, notice: NoticeKey, message: Due['message'], people: string[]) => {
  const rule = place.rules.get(notice);

  return rule?.on
    ? [
        {
          propertyId: place.property.id,
          notice,
          rule,
          message,
          people: rule.responsible ? people : [],
        },
      ]
    : [];
};

const isOn = (place: Place, notice: NoticeKey) => place.rules.get(notice)?.on === true;

const countOf = async (rows: PromiseLike<{ value: number }[]>) => {
  const [row] = await rows;

  return row?.value ?? 0;
};

export const brief = async (place: Place): Promise<Due[]> => {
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

export const notArrived = async (place: Place): Promise<Due[]> => {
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

export const lateCheckOut = async (place: Place): Promise<Due[]> => {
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

export const cleaningOverdue = async (place: Place): Promise<Due[]> => {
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
