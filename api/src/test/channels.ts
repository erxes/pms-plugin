import { randomUUID } from 'node:crypto';
import { channexAccount, channexOf, channexRevision } from './fake-channex.ts';
import { type Client, daysFromNow, hotel, NIGHT } from './helpers.ts';
import { runQueuedJobs } from './jobs.ts';

/**
 * A test hotel connected in create mode, so its maps are made, to a new Channex account or to
 * `key`'s; active and pushed unless `activate` is false. The Channex ids of its room type and
 * rate plan.
 */
export const connectedHotel = async (
  client: Client,
  orgId: string,
  { activate = true, key = channexAccount() } = {},
) => {
  const place = await hotel(client);

  await client.channel.saveKey({ environment: 'sandbox', key });

  const { id } = await client.channel.connect({ propertyId: place.property.id, mode: 'create' });

  if (activate) {
    await client.channel.activate({ id });
    await runQueuedJobs(orgId);
  }

  const connection = await client.channel.get({ id });
  const roomTypeId = connection.roomMaps[0]?.externalId ?? '';
  const ratePlanId = connection.rateMaps[0]?.externalId ?? '';

  return { place, key, connection, roomTypeId, ratePlanId };
};

export type Connected = Awaited<ReturnType<typeof connectedHotel>>;

/** Channex's decimal text for an amount in the smallest unit of a two-digit currency. */
export const decimal = (amount: number) => (amount / 100).toFixed(2);

interface Room {
  /** Days from today. */
  from: number;
  to: number;
  roomId?: string;
  roomTypeId?: string;
  /** `null` sends the room without a rate, as some OTAs do. */
  ratePlanId?: string | null;
  nightly?: number;
  cancelled?: boolean;
}

interface Booking {
  rooms: Room[];
  bookingId?: string;
  status?: 'new' | 'modified' | 'cancelled';
  commission?: number;
  prepaid?: boolean;
  fee?: number;
  /** How long after now the OTA revised it. */
  minutesLater?: number;
  ota?: string;
}

const roomOf = (connected: Connected, bookingId: string, room: Room, index: number) => {
  const nights = room.to - room.from;
  const nightly = room.nightly ?? NIGHT;

  return {
    booking_room_id: room.roomId ?? `${bookingId}-${index}`,
    room_type_id: room.roomTypeId ?? connected.roomTypeId,
    rate_plan_id: room.ratePlanId === undefined ? connected.ratePlanId : room.ratePlanId,
    checkin_date: daysFromNow(room.from),
    checkout_date: daysFromNow(room.to),
    occupancy: { adults: 2, children: 0, infants: 0 },
    days: Object.fromEntries(
      Array.from({ length: nights }, (_, night) => [
        daysFromNow(room.from + night),
        decimal(nightly),
      ]),
    ),
    amount: decimal(nightly * nights),
    guests: [{ name: 'Anna', surname: 'Smith' }],
    is_cancelled: room.cancelled ?? false,
  };
};

/** A Channex booking revision for the connected hotel, the way its API answers one. */
export const revisionFor = (connected: Connected, booking: Booking) => {
  const bookingId = booking.bookingId ?? randomUUID();
  const rooms = booking.rooms.map((room, index) => roomOf(connected, bookingId, room, index));

  const amount = rooms
    .filter((room) => !room.is_cancelled)
    .reduce((sum, room) => sum + Math.round(Number(room.amount) * 100), 0);

  const ota = booking.ota ?? 'BDC';
  const at = new Date(Date.now() + (booking.minutesLater ?? 0) * 60_000);

  return {
    id: randomUUID(),
    booking_id: bookingId,
    property_id: connected.connection.externalId,
    unique_id: `${ota}-${bookingId.slice(0, 8)}`,
    ota_name: ota === 'BDC' ? 'Booking.com' : 'Expedia',
    ota_reservation_code: `${ota}${bookingId.slice(0, 6)}`,
    status: booking.status ?? 'new',
    currency: 'MNT',
    amount: decimal(booking.status === 'cancelled' ? (booking.fee ?? 0) : amount),
    ota_commission: booking.commission === undefined ? null : decimal(booking.commission),
    payment_collect: booking.prepaid ? 'ota' : 'property',
    customer: { name: 'Anna', surname: 'Smith', mail: 'anna@example.com', phone: '+97699112233' },
    rooms,
    services: booking.fee ? [{ type: 'Cancellation Fee', total_price: decimal(booking.fee) }] : [],
    notes: 'Arriving late',
    // Channex writes UTC without a zone.
    inserted_at: at.toISOString().replace('Z', ''),
  };
};

export type ChannexRevision = ReturnType<typeof revisionFor>;

/** Where Channex was told to call for the connected hotel, and the secret it sends. */
export const webhookOf = (connected: Pick<Connected, 'key' | 'connection'>) => {
  const hook = channexOf(connected.key).webhooks.find(
    (webhook) => webhook.property_id === connected.connection.externalId,
  );

  if (!hook) throw new Error('Channex has no webhook for the property');

  return { path: new URL(hook.callback_url).pathname, secret: hook.headers['x-pms-secret'] ?? '' };
};

/** Posts `body` to the plugin's webhook at `base` the way Channex does; the status. */
export const postWebhook = async (
  base: string,
  path: string,
  secret: string | undefined,
  body: unknown,
) => {
  const response = await fetch(`${base}${path}`, {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      ...(secret === undefined ? {} : { 'x-pms-secret': secret }),
    },
    body: JSON.stringify(body),
  });

  return response.status;
};

/** Channex stores the revision and calls the webhook; the jobs it queued then run. */
export const deliverRevision = async (
  base: string,
  orgId: string,
  connected: Connected,
  revision: ChannexRevision,
) => {
  channexRevision(connected.key, revision);

  const { path, secret } = webhookOf(connected);

  const status = await postWebhook(base, path, secret, {
    event: 'booking',
    property_id: revision.property_id,
    payload: {
      booking_id: revision.booking_id,
      property_id: revision.property_id,
      revision_id: revision.id,
    },
  });

  await runQueuedJobs(orgId);

  return status;
};

/** The booking a revision belongs to, as PMS holds it, with the reservations it made. */
export const bookingOf = async (
  client: Client,
  connected: Pick<Connected, 'connection'>,
  revision: Pick<ChannexRevision, 'ota_reservation_code'>,
) => {
  const { items } = await client.channelBooking.list({ connectionId: connected.connection.id });
  const found = items.find((item) => item.otaReference === revision.ota_reservation_code);

  return client.channelBooking.get({ id: found?.id ?? '' });
};

/** The free rooms Channex was last told a connected room type has on a night. */
export const availabilityOn = (connected: Connected, night: string) =>
  channexOf(connected.key)
    .availability.flat()
    .findLast(
      (value) =>
        value.property_id === connected.connection.externalId &&
        value.room_type_id === connected.roomTypeId &&
        value.date_from <= night &&
        night <= value.date_to,
    )?.availability;
