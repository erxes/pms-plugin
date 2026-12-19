import { sql } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { type Client, guest, hotel, stayOf } from '#/test/helpers.ts';

/** A one-room hotel whose day closes at midnight, so yesterday has always ended. */
export const nightHotel = async (client: Client, autoNoShow = true) => {
  const place = await hotel(client, 1);

  await client.settings.update({ propertyId: place.property.id, dayClosesAt: '00:00', autoNoShow });

  return place;
};

/** Moves a reservation and its priced nights by whole days, as if it had been booked earlier. */
export const moveStay = (org: string, id: string, days: number) =>
  withOrg(org, (tx) =>
    tx.execute(sql`
      update pms_reservations set
        check_in = check_in + ${days}::int,
        check_out = check_out + ${days}::int,
        price = jsonb_set(price, '{nights}', (
          select coalesce(jsonb_agg(
            n || jsonb_build_object('date', ((n ->> 'date')::date + ${days}::int)::text)
          ), '[]'::jsonb)
          from jsonb_array_elements(price -> 'nights') n
        ))
      where id = ${id}`),
  );

/** A guest due yesterday whom the desk never checked in. */
export const missedArrival = async (client: Client, org: string, autoNoShow: boolean) => {
  const place = await nightHotel(client, autoNoShow);

  const reservation = await client.reservation.create({
    ...stayOf(place, 1, 3),
    guests: [guest],
    confirm: true,
  });

  await moveStay(org, reservation.id, -2);

  return { place, propertyId: place.property.id, reservation };
};

/** A guest who checked in today, moved back so that last night was theirs with no room charge. */
export const unpostedNight = async (client: Client, org: string) => {
  const place = await nightHotel(client);

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });
  await moveStay(org, reservation.id, -1);

  const { folio } = await client.reservation.get({ id: reservation.id });

  return { place, propertyId: place.property.id, reservation, folioId: folio.id };
};

/** The close of the latest closed day. */
export const latestClose = async (client: Client, propertyId: string) => {
  const { close } = await client.day.audit({ propertyId });

  if (!close) throw new Error('No day is closed');

  return close;
};

/** One member asks to reopen the latest closed day, for another to approve. */
export const askToReopen = async (client: Client, propertyId: string, reason: string) =>
  client.approval.request({
    propertyId,
    requestId: crypto.randomUUID(),
    reason,
    action: { type: 'day.reopen', closeId: (await latestClose(client, propertyId)).id },
  });
