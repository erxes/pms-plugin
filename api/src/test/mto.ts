import { randomUUID } from 'node:crypto';
import { addDays } from '#/lib/dates.ts';
import { MTO_PUSH_JOB } from '#/core.ts';
import type { Client, Hotel } from './helpers.ts';
import { runJob } from './jobs.ts';

export const today = new Date().toISOString().slice(0, 10);

/** The month (`YYYY-MM`) of the day `days` from today. */
export const monthOf = (days: number) => addDays(today, days).slice(0, 7);

interface Stay {
  /** Days from today the guests checked in. */
  checkIn: number;
  room?: number;
  adults?: number;
  children?: number;
  status?: 'checked_in' | 'checked_out' | 'cancelled';
  /** The primary guest's nationality; none when null. */
  nationality?: string | null;
  customerId?: string;
}

/** A reservation from an old system, as it stood: checked out unless `status` says otherwise. */
export const importStay = (client: Client, place: Hotel, stay: Stay) => {
  const status = stay.status ?? 'checked_out';
  const checkIn = addDays(today, stay.checkIn);
  const checkOut = addDays(checkIn, 1);
  const nationality = stay.nationality === null ? {} : { nationality: stay.nationality ?? 'MN' };

  return client.reservation.import({
    externalReference: randomUUID(),
    propertyId: place.property.id,
    roomTypeId: place.roomType.id,
    ratePlanId: place.plan.id,
    roomId: place.rooms[stay.room ?? 0]?.id ?? null,
    checkIn,
    checkOut,
    adults: stay.adults ?? 1,
    children: stay.children ?? 0,
    status,
    totalAmount: 100_000,
    createdAt: `${addDays(checkIn, -10)}T09:00:00Z`,
    checkedInAt: status === 'cancelled' ? null : `${checkIn}T14:00:00Z`,
    checkedOutAt: status === 'checked_out' ? `${checkOut}T11:00:00Z` : null,
    cancelledAt: status === 'cancelled' ? `${addDays(checkIn, -5)}T09:00:00Z` : null,
    customerId: stay.customerId ?? null,
    guests: [{ firstName: 'Tourist', ...nationality }],
  });
};

/** Delivers one run of the hourly MTO job, as core's cron would; the plugin's answer. */
export const push = (orgId: string) => runJob(orgId, MTO_PUSH_JOB);
