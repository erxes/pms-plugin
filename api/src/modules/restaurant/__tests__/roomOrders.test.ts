import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { signedInGuest } from '#/modules/website/__tests__/serviceGuest.ts';
import { clientAs, daysFromNow, hotel, newOrg } from '#/test/helpers.ts';
import { addMember } from '#/test/fake-team.ts';
import { fakeCustomerTokens } from '#/test/session.ts';
import { sender, servedApp } from '#/test/website.ts';

const send = sender(servedApp());
let tokenFor: Awaited<ReturnType<typeof fakeCustomerTokens>>;

beforeAll(async () => {
  tokenFor = await fakeCustomerTokens();
});

const kitchen = async () => {
  const guest = await signedInGuest(tokenFor);
  const { org, client, place, reservation } = guest;
  const propertyId = place.property.id;
  const stay = await client.stay.checkIn({ reservationId: reservation.id });
  const outlet = await client.outlet.create({ propertyId, name: 'Restaurant' });

  const soup = await client.service.create({
    propertyId,
    kitchenOutletId: outlet.id,
    name: 'Soup',
    price: 8_500_00,
  });

  const { folio } = await client.reservation.get({ id: reservation.id });

  const charges = async () =>
    (await client.folio.get({ id: folio.id })).items.filter(
      (item) => item.sourceType === 'service_order',
    );

  // The cook works in this hotel only.
  const cook = `cook-${org}`;

  addMember(org, cook);

  await client.staff.assign({ userId: cook, propertyId });

  return { ...guest, outlet, soup, stay, charges, cook: clientAs(org, ['pms.kitchen.work'], cook) };
};

describe('room service at the kitchen', () => {
  it('cooks one guest request, shows the guest each step and bills one confirmed delivery', async () => {
    const { client, cook, soup, outlet, key, token, path, stay, charges, place, reservation } =
      await kitchen();

    const wantedAt = `${daysFromNow(1)}T12:00:00.000Z`;

    const body = {
      serviceId: soup.id,
      quantity: 2,
      wantedAt,
      note: 'No onion',
      idempotencyKey: 'soup-for-two',
    };

    const submit = () => send(`${path}/orders`, { key, token, body });
    const [first, repeated] = await Promise.all([submit(), submit()]);

    const { id, createdAt } = z
      .object({ id: z.string(), createdAt: z.iso.datetime() })
      .parse(first.body);

    expect(repeated).toEqual(first);
    const outletId = outlet.id;
    const queue = () => cook.kitchen.roomOrders({ outletId });
    const progress = () => send(`${path}/orders`, { key, token });

    const mark = (status: 'accepted' | 'ready') =>
      cook.kitchen.markRoomOrder({ outletId, id, status });

    await expect(queue()).resolves.toEqual([
      {
        id,
        name: 'Soup',
        quantity: 2,
        wantedAt: new Date(wantedAt),
        createdAt: new Date(createdAt),
        note: 'No onion',
        roomNumber: '101',
        reservationNumber: reservation.number,
        status: 'requested',
      },
    ]);
    await expect(mark('ready')).rejects.toMatchObject({ code: 'WRONG_STATUS' });
    await expect(client.serviceOrder.complete({ id })).rejects.toMatchObject({
      code: 'WRONG_STATUS',
    });
    await expect(mark('accepted')).resolves.toEqual({ id, status: 'accepted' });
    await expect(progress()).resolves.toMatchObject({ body: [{ id, status: 'accepted' }] });
    await expect(
      send(`${path}/orders/${id}/cancel`, { key, token, body: {} }),
    ).resolves.toMatchObject({ status: 409 });
    await client.service.update({ id: soup.id, price: 10_000_00 });
    await mark('ready');
    const ready = await client.serviceOrder.get({ id });
    await mark('ready');
    await expect(client.serviceOrder.get({ id })).resolves.toMatchObject({
      status: 'ready',
      readyAt: ready.readyAt,
      chargedAmount: null,
      kitchenOutletName: 'Restaurant',
    });
    expect(ready.readyAt).toBeInstanceOf(Date);
    await expect(progress()).resolves.toMatchObject({
      body: [{ id, status: 'ready', unitPrice: 8_500_00 }],
    });
    await expect(client.waiting.counts({ propertyId: place.property.id })).resolves.toMatchObject({
      serviceOrders: 1,
    });
    await expect(client.stay.checkOut({ id: stay.id, leaveBalance: true })).rejects.toMatchObject({
      code: 'ORDERS_OPEN',
    });
    await expect(charges()).resolves.toEqual([]);
    await expect(cook.serviceOrder.complete({ id })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });

    const delivered = await Promise.allSettled([
      client.serviceOrder.complete({ id }),
      client.serviceOrder.complete({ id }),
    ]);

    expect(delivered.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    await expect(queue()).resolves.toEqual([]);
    await expect(charges()).resolves.toMatchObject([
      { sourceId: id, quantity: 2, amount: 17_000_00 },
    ]);
    await expect(progress()).resolves.toMatchObject({ body: [{ id, status: 'done' }] });
  });

  it('keeps the original outlet on each order and removes cancelled orders from that kitchen', async () => {
    const { client, cook, soup, outlet, key, token, path, massage, place, reservation, charges } =
      await kitchen();

    const other = await client.outlet.create({ propertyId: place.property.id, name: 'Bar' });

    const order = (serviceId: string) =>
      client.serviceOrder.create({ serviceId, reservationId: reservation.id });

    const first = await order(soup.id);
    await client.service.update({ id: soup.id, kitchenOutletId: other.id });
    const second = await order(soup.id);
    await order(massage.id);
    await client.service.update({ id: soup.id, kitchenOutletId: null });
    const desk = await order(soup.id);
    expect(desk.kitchenOutletId).toBeNull();
    await expect(cook.kitchen.roomOrders({ outletId: outlet.id })).resolves.toMatchObject([
      { id: first.id },
    ]);
    await expect(cook.kitchen.roomOrders({ outletId: other.id })).resolves.toMatchObject([
      { id: second.id },
    ]);
    await expect(client.outlet.update({ id: outlet.id, active: false })).rejects.toMatchObject({
      code: 'KITCHEN_IN_USE',
      data: { orders: 1, services: 0 },
    });
    await expect(
      send(`${path}/orders/${first.id}/cancel`, { key, token, body: {} }),
    ).resolves.toMatchObject({ status: 200 });
    await client.outlet.update({ id: outlet.id, active: false });
    await cook.kitchen.markRoomOrder({ outletId: other.id, id: second.id, status: 'accepted' });
    await cook.kitchen.markRoomOrder({ outletId: other.id, id: second.id, status: 'ready' });
    await client.serviceOrder.cancel({ id: second.id, reason: 'Guest changed plans' });
    await expect(cook.kitchen.roomOrders({ outletId: other.id })).resolves.toEqual([]);
    await expect(charges()).resolves.toEqual([]);
  });

  it('limits routing to active outlets of the property and kitchen work to its permission and tenant', async () => {
    const { client, org, cook, outlet, soup, reservation } = await kitchen();
    const desk = clientAs(org, ['pms.service.work', 'pms.service.view']);
    const foreign = clientAs(newOrg());

    const { id } = await desk.serviceOrder.create({
      reservationId: reservation.id,
      serviceId: soup.id,
    });

    const elsewhere = await hotel(client);

    const wrong = await client.outlet.create({
      propertyId: elsewhere.property.id,
      name: 'Outside',
    });

    const input = { id, outletId: outlet.id, status: 'accepted' } as const;
    await expect(desk.kitchen.roomOrders(input)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(desk.kitchen.markRoomOrder(input)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(desk.service.update({ id: soup.id, kitchenOutletId: null })).rejects.toMatchObject(
      { code: 'NOT_ALLOWED' },
    );
    await expect(foreign.kitchen.roomOrders(input)).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'outlet' },
    });
    await expect(foreign.kitchen.markRoomOrder(input)).rejects.toMatchObject({ code: 'NOT_FOUND' });
    // The cook, assigned to the first hotel only, may not work in the second; the owner finds no order there.
    await expect(
      cook.kitchen.markRoomOrder({ ...input, outletId: wrong.id }),
    ).rejects.toMatchObject({ code: 'PROPERTY_ACCESS' });
    await expect(
      client.kitchen.markRoomOrder({ ...input, outletId: wrong.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      client.service.update({ id: soup.id, kitchenOutletId: wrong.id }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'outlet' },
    });
    await expect(client.outlet.update({ id: outlet.id, active: false })).rejects.toMatchObject({
      code: 'KITCHEN_IN_USE',
      data: { services: 1, orders: 1 },
    });
    await client.outlet.update({ id: wrong.id, active: false });
    await expect(
      client.service.create({
        propertyId: elsewhere.property.id,
        name: 'Rice',
        price: 0,
        kitchenOutletId: wrong.id,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'outlet' } });
  });
});
