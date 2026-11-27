import { addCustomer, addProduct } from '#/test/fake-core.ts';
import { clientAs, hotel, newOrg, stayOf } from '#/test/helpers.ts';
import type { fakeCustomerTokens } from '#/test/session.ts';
import { websiteKey } from '#/test/website.ts';

export const MASSAGE = 8_000_000;

export const signedInGuest = async (tokenFor: Awaited<ReturnType<typeof fakeCustomerTokens>>) => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);

  const key = await websiteKey(client, place.property.id);

  const customer = addCustomer(org, { firstName: 'Saraa', primaryEmail: 'saraa@example.com' });
  const token = await tokenFor(org, customer.id);

  const product = await addProduct(org, {
    name: 'Massage',
    kind: 'service',
    price: MASSAGE,
    currency: 'MNT',
  });

  const massage = await client.service.create({
    propertyId: place.property.id,
    productId: product.id,
    description: 'Sixty minutes',
    opensAt: '08:00',
    closesAt: '18:30',
    durationMinutes: 60,
  });

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    customerId: customer.id,
    guests: [{ customerId: customer.id }],
    confirm: true,
  });

  const path = `/portal/v1/me/reservations/${reservation.number}`;

  return { org, client, place, key, token, product, massage, reservation, path };
};

export const inHouse = async (tokenFor: Awaited<ReturnType<typeof fakeCustomerTokens>>) => {
  const setup = await signedInGuest(tokenFor);

  await setup.client.stay.checkIn({ reservationId: setup.reservation.id });

  return setup;
};
