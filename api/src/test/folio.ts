import {
  type Client,
  auditEntriesOf,
  eventsOf,
  guest,
  type Hotel,
  hotel,
  clientAs,
  newOrg,
  stayOf,
} from '#/test/helpers.ts';

// The folio a ledger test works on, and what it reads back.

export const inHouse = async (client: Client, place: Hotel, roomIndex = 0) => {
  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 1),
    roomId: place.rooms[roomIndex]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  return (await client.reservation.get({ id: reservation.id })).folio;
};

export const setup = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);
  const folio = await inHouse(client, place);

  return { org, client, place, folio };
};

/** The reasons the folio's balance changed for since check-in, in order. */
export const reasonsOf = async (org: string, folioId: string) =>
  (await eventsOf(org))
    .filter((event) => event.type === 'pms.folio.balance_changed' && event.entity_id === folioId)
    .map((event) => ({ reason: event.payload.reason, summary: event.summary }))
    .filter(({ reason }) => reason !== 'Room charges posted at check-in');

export const auditsOf = async (org: string, action: string) =>
  (await auditEntriesOf(org)).filter((entry) => entry.action === action);

/** Pays what is left and closes the folio. */
export const settle = async (client: Client, folioId: string) => {
  const { totals } = await client.folio.get({ id: folioId });

  await client.payment.record({ folioId, method: 'cash', amount: totals.balance });
  await client.folio.setClosed({ id: folioId, closed: true });
};

export const missing = (record: string, name = record) => ({
  code: 'NOT_FOUND',
  message: `No such ${name}`,
  data: { record },
});

export const closed = (number: string) => ({
  code: 'FOLIO_CLOSED',
  message: `Folio ${number} is closed`,
});
