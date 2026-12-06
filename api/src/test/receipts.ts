import { randomUUID } from 'node:crypto';
import { type Client, guest, hotel, stayOf } from '#/test/helpers.ts';

// What an eBarimt receipt test for a recorded payment works on.

/** Core's reference for the invoice a folio payment's receipt is issued on. */
export const RECEIPTS = 'pms_folio_payment';

export const AMOUNT = 20_000_00;

/** A checked-in stay with an eBarimt config picked for its property: the stay's folio. */
export const stayingFolio = async (client: Client) => {
  const place = await hotel(client);

  await client.property.setPayments({
    propertyId: place.property.id,
    gatewayIds: ['qpay-1'],
    ebarimtId: 'ebarimt-1',
  });

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  return (await client.reservation.get({ id: reservation.id })).folio;
};

/** An outlet on a new property in `currency`, selling one dish at `price`: a check with it on. */
export const walkInCheck = async (client: Client, currency: string, price: number) => {
  const property = await client.property.create({
    code: `H${randomUUID().slice(0, 6)}`,
    name: 'Test Hotel',
    timezone: 'UTC',
    currency,
  });

  const outlet = await client.outlet.create({ propertyId: property.id, name: 'Restaurant' });
  const dish = await client.outlet.addItem({ outletId: outlet.id, name: 'Dish', price });
  const check = await client.check.open({ outletId: outlet.id });

  await client.check.addLine({ checkId: check.id, itemId: dish.id });

  return check;
};

export const paymentOf = async (client: Client, folioId: string, paymentId: string) => {
  const { payments } = await client.folio.get({ id: folioId });

  return payments.find((payment) => payment.id === paymentId);
};

/** The folio's receipts still in force: issued and neither returned nor replaced. */
export const activeReceipts = async (client: Client, folioId: string) =>
  (await client.receipt.list({ folioId })).filter(
    ({ kind, status, inactiveAt }) => kind === 'put' && status === 'success' && !inactiveAt,
  );
