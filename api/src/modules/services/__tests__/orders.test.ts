import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { wrongProperty } from '#/test/estate.ts';
import { missing } from '#/test/folio.ts';
import {
  clientAs,
  type Client,
  daysFromNow,
  eventsOf,
  guest,
  hotel,
  newOrg,
  NIGHT,
  stayOf,
} from '#/test/helpers.ts';

/** ₮80,000 in the currency's smallest unit. */
const MASSAGE = 8_000_000;

/** A hotel with massage on its menu and a confirmed two-night booking from today. */
const booked = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);

  const product = await addProduct(org, {
    name: 'Massage',
    kind: 'service',
    price: MASSAGE,
    currency: 'MNT',
  });

  const massage = await client.service.create({
    propertyId: place.property.id,
    productId: product.id,
  });

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  return { org, client, place, product, massage, reservation };
};

const inHouse = async () => {
  const setup = await booked();
  const stay = await setup.client.stay.checkIn({ reservationId: setup.reservation.id });

  return { ...setup, stay };
};

const folioOf = async (client: Client, reservationId: string) => {
  const { folio } = await client.reservation.get({ id: reservationId });

  return client.folio.get({ id: folio.id });
};

const serviceItems = async (client: Client, reservationId: string) =>
  (await folioOf(client, reservationId)).items.filter(
    (item) => item.sourceType === 'service_order',
  );

describe('service orders', () => {
  it('keeps the requested time and duration even when the menu duration changes', async () => {
    const { client, reservation, massage } = await inHouse();
    const wantedAt = new Date(`${daysFromNow(1)}T07:00:00Z`);
    const request = { reservationId: reservation.id, serviceId: massage.id, wantedAt };
    await client.service.update({ id: massage.id, durationMinutes: 90 });
    const order = await client.serviceOrder.create(request);
    await client.service.update({ id: massage.id, durationMinutes: 45 });

    await expect(client.serviceOrder.get({ id: order.id })).resolves.toMatchObject({
      wantedAt,
      durationMinutes: 90,
    });
    await expect(
      client.serviceOrder.create({ ...request, durationMinutes: 30 }),
    ).resolves.toMatchObject({
      wantedAt,
      durationMinutes: 30,
    });
    await expect(
      client.serviceOrder.create({ ...request, durationMinutes: 0 }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('takes an order from the desk for a guest in the house', async () => {
    const { org, client, place, massage, reservation } = await inHouse();

    const order = await client.serviceOrder.create({
      reservationId: reservation.id,
      serviceId: massage.id,
      quantity: 2,
      note: 'Strong pressure',
    });

    expect(order).toMatchObject({
      propertyId: place.property.id,
      reservationId: reservation.id,
      serviceId: massage.id,
      name: 'Massage',
      quantity: 2,
      unitPrice: MASSAGE,
      note: 'Strong pressure',
      status: 'requested',
      channel: 'desk',
      createdBy: `user-${org}`,
      folioItemId: null,
    });
    const { propertyId, id: reservationId } = reservation;

    await expect(client.serviceOrder.list({ propertyId, reservationId })).resolves.toEqual({
      items: [
        expect.objectContaining({
          id: order.id,
          propertyName: 'Test Hotel',
          reservationNumber: reservation.number,
          roomNumber: '101',
          guestName: 'Bat Bold',
          currency: 'MNT',
        }),
      ],
      nextCursor: null,
      totalCount: 1,
    });
    await expect(client.serviceOrder.get({ id: order.id })).resolves.toMatchObject({
      id: order.id,
      roomNumber: '101',
    });
  });

  it('refuses an order before check-in and after check-out, and writes nothing', async () => {
    const { client, massage, reservation } = await booked();

    const order = () =>
      client.serviceOrder.create({ reservationId: reservation.id, serviceId: massage.id });

    await expect(order()).rejects.toMatchObject({ code: 'NOT_IN_HOUSE' });

    const stay = await client.stay.checkIn({ reservationId: reservation.id });

    await client.stay.checkOut({ id: stay.id, leaveBalance: true });

    await expect(order()).rejects.toMatchObject({ code: 'NOT_IN_HOUSE' });

    const { propertyId, id: reservationId } = reservation;
    const listed = client.serviceOrder.list({ propertyId, reservationId });

    await expect(listed).resolves.toEqual({ items: [], nextCursor: null, totalCount: 0 });
  });

  it('refuses a service off the menu or on another property’s menu', async () => {
    const { client, product, massage, reservation } = await inHouse();
    const { property } = await hotel(client);
    const theirs = await client.service.create({ propertyId: property.id, productId: product.id });

    await client.service.update({ id: massage.id, active: false });

    const order = (serviceId: string) =>
      client.serviceOrder.create({ reservationId: reservation.id, serviceId });

    await expect(order(massage.id)).rejects.toMatchObject(missing('service'));
    await expect(order(theirs.id)).rejects.toMatchObject(wrongProperty('serviceId'));
  });

  it('refuses an order when the menu’s currency is no longer the stay’s', async () => {
    const { org, client, place, massage, reservation } = await inHouse();

    // A property in use cannot change currency any more; older data may still disagree.
    await withOrg(org, (tx) =>
      tx.execute(sql`update pms_properties set currency = 'USD' where id = ${place.property.id}`),
    );

    await expect(
      client.serviceOrder.create({ reservationId: reservation.id, serviceId: massage.id }),
    ).rejects.toMatchObject({ code: 'CURRENCY_MISMATCH', data: { currency: 'MNT' } });
  });

  it('charges the folio once when staff accept and complete an order', async () => {
    const { org, client, product, massage, reservation } = await inHouse();

    const order = await client.serviceOrder.create({
      reservationId: reservation.id,
      serviceId: massage.id,
      quantity: 2,
    });

    const accepted = await client.serviceOrder.accept({ id: order.id });

    expect(accepted).toMatchObject({ status: 'accepted', assigneeId: `user-${org}` });
    expect(accepted.acceptedAt).toBeInstanceOf(Date);

    const done = await client.serviceOrder.complete({ id: order.id });

    expect(done.status).toBe('done');
    expect(done.doneAt).toBeInstanceOf(Date);
    await expect(serviceItems(client, reservation.id)).resolves.toMatchObject([
      {
        id: done.folioItemId,
        kind: 'service',
        description: 'Massage',
        productId: product.id,
        quantity: 2,
        unitPrice: MASSAGE,
        amount: 2 * MASSAGE,
        sourceId: order.id,
      },
    ]);
    await expect(client.serviceOrder.complete({ id: order.id })).rejects.toMatchObject({
      code: 'WRONG_STATUS',
      data: { status: 'done' },
    });
    await expect(serviceItems(client, reservation.id)).resolves.toHaveLength(1);
    expect((await folioOf(client, reservation.id)).totals.charges).toBe(2 * NIGHT + 2 * MASSAGE);
  });

  it('keeps a folio open while an order could still be charged to it', async () => {
    const { client, massage, reservation } = await inHouse();
    const folio = await folioOf(client, reservation.id);

    const order = await client.serviceOrder.create({
      reservationId: reservation.id,
      serviceId: massage.id,
    });

    await client.serviceOrder.accept({ id: order.id });
    await client.payment.record({ folioId: folio.id, method: 'cash', amount: 2 * NIGHT });

    await expect(client.folio.setClosed({ id: folio.id, closed: true })).rejects.toMatchObject({
      code: 'ORDERS_OPEN',
      data: { count: 1 },
    });

    await client.serviceOrder.cancel({ id: order.id });

    await expect(client.folio.setClosed({ id: folio.id, closed: true })).resolves.toMatchObject({
      status: 'closed',
    });
    await expect(serviceItems(client, reservation.id)).resolves.toEqual([]);
  });

  it('cancels an order without charging, and then refuses to work it', async () => {
    const { client, massage, reservation } = await inHouse();
    const before = (await folioOf(client, reservation.id)).totals;

    const order = await client.serviceOrder.create({
      reservationId: reservation.id,
      serviceId: massage.id,
    });

    await client.serviceOrder.accept({ id: order.id });

    const cancelled = await client.serviceOrder.cancel({
      id: order.id,
      reason: 'Therapist is ill',
    });

    expect(cancelled).toMatchObject({ status: 'cancelled', cancelReason: 'Therapist is ill' });
    expect(cancelled.cancelledAt).toBeInstanceOf(Date);
    expect((await folioOf(client, reservation.id)).totals).toEqual(before);
    await expect(client.serviceOrder.complete({ id: order.id })).rejects.toMatchObject({
      code: 'WRONG_STATUS',
      data: { status: 'cancelled' },
    });
    await expect(client.serviceOrder.accept({ id: order.id })).rejects.toMatchObject({
      code: 'WRONG_STATUS',
    });
  });

  it('files the order, its delivery and its cancellation on the guest’s timeline', async () => {
    const { org, client, massage, reservation } = await inHouse();

    const order = () =>
      client.serviceOrder.create({ reservationId: reservation.id, serviceId: massage.id });

    const delivered = await order();
    const dropped = await order();

    await client.serviceOrder.complete({ id: delivered.id });
    await client.serviceOrder.cancel({ id: dropped.id, reason: 'Not needed' });

    const events = (await eventsOf(org)).filter((event) => event.type.startsWith('pms.service.'));

    expect(events).toMatchObject([
      {
        type: 'pms.service.ordered',
        subject_id: reservation.customerId,
        entity_type: 'pms.service_order',
        entity_id: delivered.id,
        payload: {
          serviceOrderId: delivered.id,
          name: 'Massage',
          quantity: 1,
          unitPrice: MASSAGE,
          currency: 'MNT',
          number: reservation.number,
          roomNumber: '101',
          channel: 'desk',
        },
      },
      { type: 'pms.service.ordered', entity_id: dropped.id },
      {
        type: 'pms.service.done',
        subject_id: reservation.customerId,
        entity_id: delivered.id,
        payload: { amount: MASSAGE },
      },
      {
        type: 'pms.service.cancelled',
        subject_id: reservation.customerId,
        entity_id: dropped.id,
        payload: { reason: 'Not needed' },
      },
    ]);
    expect(reservation.customerId).toEqual(expect.any(String));
  });

  it('shows what the folio was charged where tax comes on top of the price', async () => {
    const { client, place, massage, reservation } = await inHouse();
    const tax = { taxPercent: 10, taxIncluded: false };

    await client.settings.update({ propertyId: place.property.id, ...tax });

    const order = await client.serviceOrder.create({
      reservationId: reservation.id,
      serviceId: massage.id,
      quantity: 2,
    });

    await expect(client.serviceOrder.get({ id: order.id })).resolves.toMatchObject({
      chargedAmount: null,
    });
    await client.serviceOrder.complete({ id: order.id });
    await expect(client.serviceOrder.get({ id: order.id })).resolves.toMatchObject({
      unitPrice: MASSAGE,
      chargedAmount: 2 * MASSAGE * 1.1,
    });
  });

  it('keeps a guest in the house until their orders are done or cancelled', async () => {
    const { client, place, massage, reservation, stay } = await inHouse();

    const order = await client.serviceOrder.create({
      reservationId: reservation.id,
      serviceId: massage.id,
    });

    const leave = () => client.stay.checkOut({ id: stay.id, leaveBalance: true });
    const board = () => client.stay.board({ propertyId: place.property.id });

    await expect(leave()).rejects.toMatchObject({ code: 'ORDERS_OPEN', data: { count: 1 } });
    await client.serviceOrder.accept({ id: order.id });
    await expect(board()).resolves.toMatchObject({ inHouse: [{ hasOpenOrders: true }] });
    await expect(leave()).rejects.toMatchObject({ code: 'ORDERS_OPEN', data: { count: 1 } });
    await client.serviceOrder.cancel({ id: order.id, reason: 'Guest is leaving' });
    await expect(board()).resolves.toMatchObject({ inHouse: [{ hasOpenOrders: false }] });
    await expect(leave()).resolves.toMatchObject({ status: 'checked_out' });
  });
});
