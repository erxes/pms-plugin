import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { addCustomer } from '#/test/fake-core.ts';
import { clientAs, daysFromNow, hotel, newOrg, stayOf } from '#/test/helpers.ts';
import { fakeCustomerTokens } from '#/test/session.ts';
import { sender, servedApp, websiteCaller, websiteKey } from '#/test/website.ts';

const address = servedApp();
const call = websiteCaller(address);
const send = sender(address);

let tokenFor: Awaited<ReturnType<typeof fakeCustomerTokens>>;

beforeAll(async () => {
  tokenFor = await fakeCustomerTokens();
});

/** A hotel whose property, room type and rate plan staff translated into Mongolian. */
const translatedHotel = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);

  await client.property.update({
    id: place.property.id,
    description: 'By the river',
    policies: 'No smoking',
    translations: {
      mn: { name: 'Тест зочид буудал', description: 'Голын эрэгт', policies: '' },
    },
  });
  await client.roomType.update({
    id: place.roomType.id,
    bedConfiguration: '1 king',
    amenities: ['Wi-Fi'],
    translations: {
      mn: { name: 'Стандарт', bedConfiguration: '1 том ор', amenities: ['Вай-фай'] },
    },
  });
  await client.ratePlan.update({
    id: place.plan.id,
    translations: { mn: { name: 'Шилдэг үнэ' } },
  });

  return { org, client, place, key: await websiteKey(client, place.property.id) };
};

const stay = (propertyId: string) =>
  `/availability?propertyId=${propertyId}&checkIn=${daysFromNow(10)}&checkOut=${daysFromNow(12)}&adults=2`;

describe('portal text in the language a site asks for', () => {
  it('stores what staff typed in each language', async () => {
    const { client, place } = await translatedHotel();

    await expect(client.property.get({ id: place.property.id })).resolves.toMatchObject({
      name: 'Test Hotel',
      translations: { mn: { name: 'Тест зочид буудал', description: 'Голын эрэгт' } },
    });
    await expect(client.roomType.get({ id: place.roomType.id })).resolves.toMatchObject({
      translations: { mn: { name: 'Стандарт', amenities: ['Вай-фай'] } },
    });
  });

  it('answers in Mongolian when asked, keeping the text nobody translated', async () => {
    const { place, key } = await translatedHotel();
    const id = place.property.id;

    await expect(call('/properties?lang=mn', key)).resolves.toMatchObject({
      status: 200,
      body: { items: [{ id, name: 'Тест зочид буудал' }] },
    });

    const details = await call(`/properties/${id}?lang=mn`, key);

    expect(details.body).toMatchObject({
      name: 'Тест зочид буудал',
      description: 'Голын эрэгт',
      // An empty translation leaves the text staff typed.
      policies: 'No smoking',
      roomTypes: [{ name: 'Стандарт', bedConfiguration: '1 том ор', amenities: ['Вай-фай'] }],
      ratePlans: [{ name: 'Шилдэг үнэ', description: '' }],
    });
    expect(details.body).not.toHaveProperty('translations');

    await expect(call(`${stay(id)}&lang=MN`, key)).resolves.toMatchObject({
      body: {
        items: [{ roomTypeName: 'Стандарт', offers: [{ ratePlanName: 'Шилдэг үнэ' }] }],
      },
    });
  });

  it('answers with the text staff typed without a language or for one nobody translates into', async () => {
    const { place, key } = await translatedHotel();
    const id = place.property.id;

    for (const query of ['', '?lang=en', '?lang=fr', '?lang=']) {
      await expect(call(`/properties/${id}${query}`, key)).resolves.toMatchObject({
        status: 200,
        body: {
          name: 'Test Hotel',
          description: 'By the river',
          roomTypes: [{ name: 'Standard', bedConfiguration: '1 king', amenities: ['Wi-Fi'] }],
          ratePlans: [{ name: 'Best available' }],
        },
      });
    }

    await expect(call(`${stay(id)}&lang=fr`, key)).resolves.toMatchObject({
      body: { items: [{ roomTypeName: 'Standard', offers: [{ ratePlanName: 'Best available' }] }] },
    });
  });

  it("translates a table's menu, its hall and its outlet", async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    const outlet = await client.outlet.create({
      propertyId: place.property.id,
      name: 'Restaurant',
      translations: { mn: { name: 'Ресторан' } },
    });

    const dish = await client.outlet.addItem({
      outletId: outlet.id,
      name: 'Dumplings',
      price: 9_000_00,
    });

    await client.outlet.updateItem({
      id: dish.id,
      description: 'Steamed',
      translations: { mn: { name: 'Бууз', description: 'Жигнэсэн' } },
    });

    const [table] = await client.outlet.addTables({
      outletId: outlet.id,
      names: ['5'],
      hallName: 'Main hall',
    });

    const [hall] = await client.outlet.halls({
      propertyId: outlet.propertyId,
      outletId: outlet.id,
    });

    await client.outlet.updateHall({
      id: hall?.id ?? '',
      translations: { mn: { name: 'Үндсэн танхим' } },
    });

    const key = await websiteKey(client, place.property.id);
    const path = `/tables/${table?.id ?? ''}`;

    await expect(call(`${path}?lang=mn`, key)).resolves.toMatchObject({
      status: 200,
      body: {
        outletName: 'Ресторан',
        hallName: 'Үндсэн танхим',
        dishes: [{ id: dish.id, name: 'Бууз', description: 'Жигнэсэн' }],
      },
    });
    await expect(call(path, key)).resolves.toMatchObject({
      body: {
        outletName: 'Restaurant',
        hallName: 'Main hall',
        dishes: [{ name: 'Dumplings', description: 'Steamed' }],
      },
    });

    // An order keeps the name the kitchen knows the dish by; the guest reads it in theirs.
    const placed = await call(`${path}/orders`, key, {
      lines: [{ dishId: dish.id, quantity: 1 }],
      idempotencyKey: 'translated-order',
    });

    expect(placed).toMatchObject({ body: { lines: [{ name: 'Dumplings' }] } });

    const orderId = z.object({ id: z.string() }).parse(placed.body).id;

    await expect(call(`/orders/${orderId}?lang=mn`, key)).resolves.toMatchObject({
      status: 200,
      body: { lines: [{ name: 'Бууз' }] },
    });
    await expect(call(`/orders/${orderId}`, key)).resolves.toMatchObject({
      body: { lines: [{ name: 'Dumplings' }] },
    });
    await expect(call(`/orders/${orderId}?lang=fr`, key)).resolves.toMatchObject({
      body: { lines: [{ name: 'Dumplings' }] },
    });
  });

  it("translates a guest's service menu", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const key = await websiteKey(client, place.property.id);
    const customer = addCustomer(org, { firstName: 'Saraa', primaryEmail: 'saraa@example.com' });
    const token = await tokenFor(org, customer.id);

    await client.service.create({
      propertyId: place.property.id,
      name: 'Massage',
      price: 80_000_00,
      description: 'Sixty minutes',
      translations: { mn: { name: 'Массаж', description: 'Жаран минут' } },
    });

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 2),
      roomId: place.rooms[0]?.id,
      customerId: customer.id,
      guests: [{ customerId: customer.id }],
      confirm: true,
    });

    const path = `/portal/v1/me/reservations/${reservation.number}/services`;

    await expect(send(`${path}?lang=mn`, { key, token })).resolves.toMatchObject({
      status: 200,
      body: [{ name: 'Массаж', description: 'Жаран минут' }],
    });
    await expect(send(path, { key, token })).resolves.toMatchObject({
      body: [{ name: 'Massage', description: 'Sixty minutes' }],
    });

    await client.stay.checkIn({ reservationId: reservation.id });

    const [massage] = await client.service.list({ propertyId: place.property.id });
    const orders = `/portal/v1/me/reservations/${reservation.number}/orders`;

    await expect(
      send(orders, {
        key,
        token,
        body: { serviceId: massage?.id ?? '', quantity: 1, idempotencyKey: 'translated-massage' },
      }),
    ).resolves.toMatchObject({ body: { service: 'Massage' } });

    await expect(send(`${orders}?lang=mn`, { key, token })).resolves.toMatchObject({
      status: 200,
      body: [{ service: 'Массаж' }],
    });
    await expect(send(orders, { key, token })).resolves.toMatchObject({
      body: [{ service: 'Massage' }],
    });
  });
});
