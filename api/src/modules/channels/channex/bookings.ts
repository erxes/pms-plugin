import { fromDecimal } from '@erxes/plugin-sdk/integrations';
import { z } from 'zod';
import { BOOKING_STATUSES, type ChannelBooking } from '#/db/schema/channelBookings.ts';
import { type Account, ChannelError, type Inbound, type Revision } from '../adapter.ts';
import { send } from './http.ts';

const Occupancy = z.object({
  adults: z.number().int().min(0),
  children: z.number().int().min(0).nullish(),
  infants: z.number().int().min(0).nullish(),
});

const Person = z.object({ name: z.string().nullish(), surname: z.string().nullish() });

const Room = z.object({
  booking_room_id: z.string().nullish(),
  room_type_id: z.string().nullish(),
  rate_plan_id: z.string().nullish(),
  checkin_date: z.iso.date(),
  checkout_date: z.iso.date(),
  occupancy: Occupancy,
  days: z.record(z.string(), z.string()).nullish(),
  amount: z.string().nullish(),
  guests: z.array(Person).nullish(),
  is_cancelled: z.boolean().nullish(),
});

const Customer = Person.extend({
  mail: z.string().nullish(),
  phone: z.string().nullish(),
  country: z.string().nullish(),
  language: z.string().nullish(),
});

const Service = z.object({ type: z.string().nullish(), total_price: z.string().nullish() });

/** Channex writes UTC times without a zone, which `Date` would read as the server's local time. */
const Moment = z
  .string()
  .transform((value) => (/(?:Z|[+-]\d{2}:\d{2})$/.test(value) ? value : `${value}Z`))
  .pipe(z.iso.datetime({ offset: true }))
  .transform((value) => new Date(value).toISOString());

const Attributes = z.object({
  id: z.string(),
  booking_id: z.string(),
  property_id: z.string().nullish(),
  unique_id: z.string().nullish(),
  ota_name: z.string().nullish(),
  ota_reservation_code: z.string().nullish(),
  status: z.enum(BOOKING_STATUSES),
  currency: z.string().length(3),
  amount: z.string().nullish(),
  ota_commission: z.string().nullish(),
  payment_collect: z.string().nullish(),
  customer: Customer.nullish(),
  rooms: z.array(Room).nullish(),
  services: z.array(Service).nullish(),
  notes: z.string().nullish(),
  inserted_at: Moment,
});

type Attributes = z.infer<typeof Attributes>;

const Raw = z.object({ attributes: z.record(z.string(), z.unknown()) });

const One = z.object({ data: Raw });

const Many = z.object({ data: z.array(Raw) });

const Acked = z.unknown();

const Event = z.object({
  event: z.string(),
  property_id: z.string().nullish(),
  payload: z.record(z.string(), z.unknown()).nullish(),
});

const BookingEvent = z.object({ revision_id: z.string() });

/** Channex masks a guest's contact with stars once the revision is acknowledged. */
const text = (value: string | null | undefined) => (value && !/^\*+$/.test(value) ? value : '');

const amountOf = (value: string | null | undefined, currency: string) =>
  value ? fromDecimal(value, currency) : 0;

const nameOf = (person: z.infer<typeof Person> | undefined) =>
  [text(person?.name), text(person?.surname)].join(' ').trim();

const roomOf = (booking: Attributes, room: z.infer<typeof Room>, index: number) => ({
  externalId: room.booking_room_id ?? `${booking.booking_id}:${index}`,
  roomTypeExternalId: room.room_type_id ?? null,
  ratePlanExternalId: room.rate_plan_id ?? null,
  checkIn: room.checkin_date,
  checkOut: room.checkout_date,
  adults: room.occupancy.adults,
  children: (room.occupancy.children ?? 0) + (room.occupancy.infants ?? 0),
  nights: Object.entries(room.days ?? {})
    .toSorted(([a], [b]) => a.localeCompare(b))
    .map(([date, amount]) => ({ date, amount: fromDecimal(amount, booking.currency) })),
  amount: amountOf(room.amount, booking.currency),
  guestName: nameOf(room.guests?.[0]),
  cancelled: room.is_cancelled ?? false,
});

const bookingOf = (booking: Attributes): ChannelBooking => ({
  revisionId: booking.id,
  externalId: booking.booking_id,
  externalPropertyId: booking.property_id ?? null,
  ota: (booking.unique_id ?? '').split('-')[0] ?? '',
  otaName: booking.ota_name ?? '',
  otaReference: booking.ota_reservation_code ?? '',
  status: booking.status,
  revisedAt: booking.inserted_at,
  currency: booking.currency,
  amount: amountOf(booking.amount, booking.currency),
  // A cancelled revision states the fee as a booking service; its amount drops to the same sum.
  cancellationFee: (booking.services ?? [])
    .filter((service) => service.type === 'Cancellation Fee')
    .reduce((sum, service) => sum + amountOf(service.total_price, booking.currency), 0),
  commission: booking.ota_commission ? fromDecimal(booking.ota_commission, booking.currency) : null,
  prepaid: booking.payment_collect === 'ota',
  guest: {
    firstName: text(booking.customer?.name),
    lastName: text(booking.customer?.surname),
    email: text(booking.customer?.mail),
    phone: text(booking.customer?.phone),
    country: text(booking.customer?.country),
    language: text(booking.customer?.language),
  },
  rooms: (booking.rooms ?? []).map((room, index) => roomOf(booking, room, index)),
  notes: booking.notes ?? '',
});

const revisionOf = ({ attributes }: z.infer<typeof Raw>): Revision => {
  const parsed = Attributes.safeParse(attributes);

  if (!parsed.success) {
    throw new ChannelError(
      `Channex booking revision can't be read: ${z.prettifyError(parsed.error).slice(0, 300)}`,
      'refused',
    );
  }

  return { booking: bookingOf(parsed.data), raw: attributes };
};

export const feed = async (account: Account) => {
  const answer = await send(account, '/booking_revisions/feed?pagination[limit]=100', Many);

  return answer.data.map(revisionOf);
};

export const revision = async (account: Account, revisionId: string) => {
  const answer = await send(account, `/booking_revisions/${encodeURIComponent(revisionId)}`, One);

  return revisionOf(answer.data);
};

/** A booking as Channex lists it: its newest revision, under the booking's own id. */
const Booking = z.looseObject({ id: z.string(), revision_id: z.string() });

const listedRevision = ({ attributes }: z.infer<typeof Raw>) => {
  const parsed = Booking.safeParse(attributes);

  if (!parsed.success) throw new ChannelError('Channex listed a booking without its id', 'refused');
  const { id, revision_id: revisionId, ...rest } = parsed.data;

  return revisionOf({ attributes: { ...rest, id: revisionId, booking_id: id } });
};

export const booking = async (account: Account, id: string) => {
  try {
    const answer = await send(account, `/bookings/${encodeURIComponent(id)}`, One);

    return listedRevision(answer.data);
  } catch (error) {
    if (error instanceof ChannelError && error.status === 404) return null;
    throw error;
  }
};

const PAGE = 100;

/** Pages through the property's bookings arriving in the range; each as its newest revision. */
export const bookings = async (
  account: Account,
  externalPropertyId: string,
  range: { from: string; to: string },
) => {
  const revisions: Revision[] = [];

  const readPage = async (page: number): Promise<Revision[]> => {
    const query = new URLSearchParams({
      'filter[property_id]': externalPropertyId,
      'filter[arrival_date][gte]': range.from,
      'filter[arrival_date][lte]': range.to,
      'pagination[page]': String(page),
      'pagination[limit]': String(PAGE),
    });

    const answer = await send(account, `/bookings?${query.toString()}`, Many);

    revisions.push(...answer.data.map(listedRevision));

    if (answer.data.length < PAGE) return revisions;

    if (page >= 100)
      throw new ChannelError('Too many bookings. Choose a shorter period.', 'refused');

    return readPage(page + 1);
  };

  return readPage(1);
};

export const ack = async (account: Account, revisionId: string) => {
  await send(account, `/booking_revisions/${encodeURIComponent(revisionId)}/ack`, Acked, {
    method: 'POST',
  });
};

export const inbound = (body: unknown): Inbound | null => {
  const parsed = Event.safeParse(body);

  if (!parsed.success) return null;
  const { event, payload } = parsed.data;
  const externalPropertyId = parsed.data.property_id ?? null;
  const bookingEvent = BookingEvent.safeParse(payload);

  if (event.startsWith('booking') && bookingEvent.success) {
    return { kind: 'booking', revisionId: bookingEvent.data.revision_id, externalPropertyId };
  }

  return {
    kind: 'notice',
    event,
    externalPropertyId,
    text: JSON.stringify(payload ?? {}).slice(0, 500),
  };
};
