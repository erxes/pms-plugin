import { expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { addCustomer } from '#/test/fake-core.ts';
import { clientAs, daysFromNow, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';
import { fakeCustomerTokens } from '#/test/session.ts';
import { sender, servedApp, websiteCaller, websiteKey } from '#/test/website.ts';

const address = servedApp();
const call = websiteCaller(address);
const send = sender(address);

it('chooses each field in the requested language and keeps base amenities when a translation is cleared', async () => {
  const client = clientAs(newOrg());
  const place = await hotel(client);
  const key = await websiteKey(client, place.property.id);
  const path = `/properties/${place.property.id}`;

  await client.roomType.update({
    id: place.roomType.id,
    description: 'Courtyard view',
    amenities: ['Wi-Fi', 'Desk'],
    translations: {
      en: { name: 'Courtyard king', description: '   ', amenities: ['Writing desk'] },
      mn: { description: 'Цэцэрлэг харсан', amenities: [] },
    },
  });

  const room = { id: place.roomType.id, fromPrice: NIGHT };

  for (const [language, expected] of [
    [
      '%20En%20',
      { name: 'Courtyard king', description: 'Courtyard view', amenities: ['Writing desk'] },
    ],
    ['mn', { name: 'Standard', description: 'Цэцэрлэг харсан', amenities: ['Wi-Fi', 'Desk'] }],
    ['en-US', { name: 'Standard', description: 'Courtyard view', amenities: ['Wi-Fi', 'Desk'] }],
  ] as const) {
    await expect(call(`${path}?lang=${language}`, key)).resolves.toMatchObject({
      status: 200,
      body: { roomTypes: [{ ...room, ...expected }] },
    });
  }
});

it('rejects language tags over the query limit and keeps inventory and prices when translating offers', async () => {
  const client = clientAs(newOrg());
  const place = await hotel(client);
  const key = await websiteKey(client, place.property.id);
  const { propertyId, checkIn, checkOut } = stayOf(place, 10, 12);
  const path = `/availability?propertyId=${propertyId}&checkIn=${checkIn}&checkOut=${checkOut}&adults=2`;

  await client.ratePlan.update({ id: place.plan.id, translations: { en: { name: 'Flexible' } } });

  const price = {
    nights: [
      { date: checkIn, price: NIGHT },
      { date: daysFromNow(11), price: NIGHT },
    ],
    roomTotal: NIGHT * 2,
  };

  for (const [language, ratePlanName] of [
    ['eN', 'Flexible'],
    ['x'.repeat(35), 'Best available'],
  ]) {
    await expect(call(`${path}&lang=${language}`, key)).resolves.toMatchObject({
      status: 200,
      body: {
        currency: 'MNT',
        items: [
          {
            roomTypeId: place.roomType.id,
            roomTypeName: 'Standard',
            available: place.rooms.length,
            offers: [{ ratePlanId: place.plan.id, ratePlanName, price, unavailable: null }],
          },
        ],
      },
    });
  }

  await expect(call(`${path}&lang=${'x'.repeat(36)}`, key)).resolves.toMatchObject({ status: 400 });
});

it('maps dish translations to their order lines and preserves ordered prices and fallback names after menu edits', async () => {
  const client = clientAs(newOrg());
  const place = await hotel(client);
  const key = await websiteKey(client, place.property.id);
  const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Restaurant' });
  const outletId = outlet.id;
  const tea = await client.outlet.addItem({ outletId, name: 'Tea', price: 1500 });
  const bun = await client.outlet.addItem({ outletId, name: 'Bun', price: 3000 });
  const [table] = await client.outlet.addTables({ outletId, names: ['5'] });

  const placed = await call(`/tables/${table?.id ?? ''}/orders`, key, {
    lines: [
      { dishId: bun.id, quantity: 2, note: 'Warm' },
      { dishId: tea.id, quantity: 1 },
    ],
    idempotencyKey: 'guest-breakfast',
  });

  const { id } = z.object({ id: z.string() }).parse(placed.body);
  const path = `/orders/${id}`;
  const original = await call(path, key);
  const bunLine = { name: 'Bun', quantity: 2, unitPrice: 3000, note: 'Warm' };
  const teaLine = { name: 'Tea', quantity: 1, unitPrice: 1500, note: '' };

  expect(original).toMatchObject({ status: 200, body: { lines: [bunLine, teaLine] } });
  await client.outlet.updateItem({
    id: tea.id,
    name: 'Iced tea',
    price: 2000,
    translations: { en: { name: 'Breakfast tea' } },
  });
  await client.outlet.updateItem({ id: bun.id, name: 'Dinner roll', price: 4000 });

  await expect(call(`${path}?lang=en`, key)).resolves.toEqual({
    ...original,
    body: { ...original.body, lines: [bunLine, { ...teaLine, name: 'Breakfast tea' }] },
  });
  await expect(call(`${path}?lang=mn`, key)).resolves.toEqual(original);
});

it('keeps a service order at its original price and reads the latest translation after the menu changes', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);
  const key = await websiteKey(client, place.property.id);
  const customer = addCustomer(org, { firstName: 'Saraa', primaryEmail: 'saraa@example.com' });
  const tokenFor = await fakeCustomerTokens();
  const token = await tokenFor(org, customer.id);

  const laundry = await client.service.create({
    propertyId: place.property.id,
    name: 'Laundry',
    price: 5000,
  });

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    customerId: customer.id,
    guests: [{ customerId: customer.id }],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });
  const path = `/portal/v1/me/reservations/${reservation.number}/orders`;

  const placed = await send(path, {
    key,
    token,
    body: {
      serviceId: laundry.id,
      quantity: 2,
      note: 'Fold separately',
      idempotencyKey: 'laundry-order',
    },
  });

  const original = z
    .looseObject({
      service: z.literal('Laundry'),
      quantity: z.literal(2),
      unitPrice: z.literal(5000),
      note: z.literal('Fold separately'),
    })
    .parse(placed.body);

  await client.service.update({
    id: laundry.id,
    name: 'Laundry and ironing',
    price: 7000,
    translations: { en: { name: 'Guest laundry' } },
  });

  await expect(send(`${path}?lang=en`, { key, token })).resolves.toEqual({
    status: 200,
    body: [{ ...original, service: 'Guest laundry' }],
  });
  await expect(send(`${path}?lang=mn`, { key, token })).resolves.toEqual({
    status: 200,
    body: [{ ...original, service: 'Laundry and ironing' }],
  });
});
