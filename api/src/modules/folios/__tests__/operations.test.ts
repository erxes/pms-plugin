import { describe, expect, it } from 'vite-plus/test';
import { addProduct, coreProduct } from '#/test/fake-core.ts';
import {
  clientAs,
  type Client,
  daysFromNow,
  eventsOf,
  guest,
  type Hotel,
  hotel,
  newOrg,
  NIGHT,
  stayOf,
} from '#/test/helpers.ts';

const inHouse = async (client: Client, place: Hotel, nights = 1) => {
  const reservation = await client.reservation.create({
    ...stayOf(place, 0, nights),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  const stay = await client.stay.checkIn({ reservationId: reservation.id });
  const { folio } = await client.reservation.get({ id: reservation.id });

  return { reservation, stay, folioId: folio.id };
};

describe('folios', () => {
  it('pages outstanding folios oldest first and keeps the default list newest first', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 3);
    const ids: string[] = [];

    for (const room of place.rooms) {
      const booking = await client.reservation.create({
        ...stayOf(place, 0, 1),
        roomId: room.id,
        guests: [guest],
        confirm: true,
      });

      await client.stay.checkIn({ reservationId: booking.id });
      ids.push((await client.reservation.get({ id: booking.id })).folio.id);
    }

    const input = { propertyId: place.property.id, unsettled: true };
    const first = await client.folio.list({ ...input, oldestFirst: true, limit: 1 });

    const next = await client.folio.list({
      ...input,
      oldestFirst: true,
      cursor: first.nextCursor ?? '',
      limit: 2,
    });

    expect([...first.items, ...next.items].map((folio) => folio.id)).toEqual(ids);
    expect(next.nextCursor).toBeNull();
    // Each row says whose room it is and when the guest stays, for the report and the statement.
    expect(first.items[0]).toMatchObject({
      roomNumber: place.rooms[0]?.number,
      checkIn: stayOf(place, 0, 1).checkIn,
      checkOut: stayOf(place, 0, 1).checkOut,
    });
    const normal = await client.folio.list(input);
    expect(normal.items.map((folio) => folio.id)).toEqual(ids.toReversed());
  });

  it('adds charges and payments up to a balance, and keeps the payment reference', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const { folioId } = await inHouse(client, place, 2);
    const minibar = await addProduct(org, { name: 'Minibar', price: 5000 });

    await client.folio.addCharge({ folioId, productId: minibar.id, quantity: 2 });

    const payment = await client.payment.record({
      folioId,
      method: 'card',
      amount: 150_000,
      reference: 'POS-TXN-881',
    });

    const folio = await client.folio.get({ id: folioId });

    expect(folio.totals).toEqual({
      charges: 2 * NIGHT + 10_000,
      paid: 150_000,
      refunded: 0,
      balance: 60_000,
    });
    expect(folio.items.map((item) => [item.kind, item.amount])).toEqual([
      ['room', NIGHT],
      ['service', 10_000],
      ['room', NIGHT],
    ]);
    expect(folio.payments).toMatchObject([
      { id: payment.id, method: 'card', reference: 'POS-TXN-881', status: 'paid' },
    ]);

    const balances = (await eventsOf(org))
      .filter((event) => event.type === 'pms.folio.balance_changed')
      .map((event) => event.payload.balance);

    expect(balances).toEqual([2 * NIGHT, 2 * NIGHT + 10_000, 60_000]);
  });

  it('posts a charge from another system once, however often it is sent', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const { folioId } = await inHouse(client, place);

    const dinner = {
      folioId,
      description: 'Dinner',
      unitPrice: 40_000,
      sourceType: 'pos_order',
      sourceId: 'order-51',
    };

    const first = await client.folio.addCharge(dinner);
    const second = await client.folio.addCharge(dinner);

    expect(second.id).toBe(first.id);
    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      totals: { charges: NIGHT + 40_000 },
    });
  });

  it('voids a charge with a reason and closes only a settled folio', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const { folioId } = await inHouse(client, place);

    const extra = await client.folio.addCharge({
      folioId,
      kind: 'fee',
      description: 'Late check-out',
      unitPrice: 8000,
    });

    await client.folio.voidItem({ itemId: extra.id, reason: 'Posted to the wrong room' });
    await expect(client.folio.setClosed({ id: folioId, closed: true })).rejects.toMatchObject({
      code: 'BALANCE_DUE',
      data: { balance: NIGHT },
    });

    await client.payment.record({ folioId, method: 'cash', amount: NIGHT });

    await expect(client.folio.setClosed({ id: folioId, closed: true })).resolves.toMatchObject({
      status: 'closed',
    });
    await expect(
      client.folio.addCharge({ folioId, kind: 'fee', description: 'Damage', unitPrice: 1000 }),
    ).rejects.toMatchObject({ code: 'FOLIO_CLOSED' });
  });

  it('charges an erxes product at its price, and a service only as a product', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const { folioId } = await inHouse(client, place);
    const laundry = await addProduct(org, { name: 'Laundry', price: 8000 });
    const spa = await addProduct(org, { name: 'Spa', price: 30, currency: 'USD' });

    await expect(
      client.folio.addCharge({ folioId, description: 'Something', unitPrice: 100 }),
    ).rejects.toMatchObject({ message: 'Pick the product this charge is for' });
    await expect(client.folio.addCharge({ folioId, productId: 'nothing' })).rejects.toMatchObject({
      message: 'No such product in erxes',
    });
    await expect(client.folio.addCharge({ folioId, productId: spa.id })).rejects.toMatchObject({
      message: 'Enter a price in MNT: Spa is in USD',
    });

    await client.folio.addCharge({ folioId, productId: laundry.id });
    await client.folio.addCharge({ folioId, productId: spa.id, unitPrice: 90_000 });

    const { items } = await client.folio.get({ id: folioId });

    expect(items.map((item) => [item.description, item.productId, item.amount])).toEqual([
      ['Room night, Best available', place.roomType.productId, NIGHT],
      ['Laundry', laundry.id, 8000],
      ['Spa', spa.id, 90_000],
    ]);
    expect(place.roomType.productId).toBeTruthy();
    expect(coreProduct(org, laundry.id)?.plugins).toContain('pms');
  });

  it('adds tax on top when prices are quoted without it', async () => {
    const client = clientAs(newOrg());

    const place = await hotel(client);

    await client.settings.update({
      propertyId: place.property.id,
      taxPercent: 10,
      taxIncluded: false,
    });
    const { reservation, folioId } = await inHouse(client, place);

    expect(reservation.price).toMatchObject({ roomTotal: NIGHT, tax: 10_000, total: 110_000 });
    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      totals: { charges: 110_000 },
    });
  });
});

describe('housekeeping and maintenance', () => {
  it('cleans a room after check-out and puts it back on the ready list', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const { stay } = await inHouse(client, place);
    const roomId = place.rooms[0]?.id ?? '';

    await client.stay.checkOut({ id: stay.id, leaveBalance: true });

    const { items } = await client.housekeeping.list({ propertyId: place.property.id });
    const taskId = items[0]?.id ?? '';

    await client.housekeeping.start({ id: taskId });
    await expect(client.housekeeping.complete({ id: taskId })).resolves.toMatchObject({
      status: 'done',
    });
    await expect(client.room.get({ id: roomId })).resolves.toMatchObject({ state: 'vacant_clean' });
    expect((await eventsOf(org)).map((event) => event.type)).toContain(
      'pms.housekeeping.task_completed',
    );
  });

  it('waits for an inspection when the property asks for one', async () => {
    const client = clientAs(newOrg());

    const place = await hotel(client);

    await client.settings.update({ propertyId: place.property.id, requireInspection: true });
    const roomId = place.rooms[0]?.id ?? '';

    await client.room.setStatus({ id: roomId, status: 'vacant_dirty' });

    const task = await client.housekeeping.create({ roomId, type: 'deep_clean' });

    await expect(client.housekeeping.complete({ id: task.id })).resolves.toMatchObject({
      status: 'awaiting_inspection',
    });
    await expect(client.room.get({ id: roomId })).resolves.toMatchObject({ state: 'vacant_dirty' });

    await expect(
      client.housekeeping.inspect({ id: task.id, passed: false, notes: 'Dust on the shelf' }),
    ).resolves.toMatchObject({ status: 'open', reopenedCount: 1 });

    await client.housekeeping.complete({ id: task.id });
    await expect(client.housekeeping.inspect({ id: task.id, passed: true })).resolves.toMatchObject(
      { status: 'done' },
    );
    await expect(client.room.get({ id: roomId })).resolves.toMatchObject({ state: 'inspected' });
  });

  it('takes a room out of order for a repair and returns it when the repair is closed', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';

    const free = () =>
      client.availability.search(stayOf(place, 0, 2)).then(({ items }) => items[0]?.available);

    const order = await client.maintenance.create({
      propertyId: place.property.id,
      roomId,
      category: 'plumbing',
      description: 'The shower leaks',
      outOfOrder: true,
    });

    expect(order).toMatchObject({ number: 'MO-000001', status: 'open', outOfOrder: true });
    await expect(client.room.get({ id: roomId })).resolves.toMatchObject({ state: 'out_of_order' });
    expect(await free()).toBe(0);

    await client.maintenance.start({ id: order.id });
    await client.maintenance.complete({
      id: order.id,
      resolution: 'New seal',
      costAmount: 25_000,
      costReference: 'PO-14',
    });

    expect(await free()).toBe(0);
    await expect(client.maintenance.close({ id: order.id })).resolves.toMatchObject({
      status: 'closed',
    });
    await expect(client.room.get({ id: roomId })).resolves.toMatchObject({ state: 'vacant_dirty' });
    expect(await free()).toBe(1);

    const completed = (await eventsOf(org)).find(
      (event) => event.type === 'pms.maintenance.order_completed',
    );

    expect(completed?.payload).toMatchObject({ costAmount: 25_000, costReference: 'PO-14' });
  });

  it('will not take a room out of order while a guest is booked into it', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id ?? '';

    await client.reservation.create({ ...stayOf(place, 2, 4), roomId, confirm: true });

    await expect(
      client.room.block({ roomId, fromDate: daysFromNow(3), reason: 'Paint' }),
    ).rejects.toMatchObject({ code: 'ROOM_RESERVED' });
  });
});

describe('reports', () => {
  it('reports occupancy, average rate and what is still owed', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 4);

    await inHouse(client, place, 2);
    await client.reservation.create({ ...stayOf(place, 1, 2), confirm: true });

    const overview = await client.report.overview({ propertyId: place.property.id });

    expect(overview).toMatchObject({
      inHouse: 1,
      arrivalsDue: 0,
      unassigned: 0,
      outstanding: { folios: 1, balance: 2 * NIGHT },
      day: { rooms: 4, sold: 1, occupancy: 25 },
      rates: { adr: NIGHT, revPar: 25_000 },
    });

    const summary = await client.report.summary({
      propertyId: place.property.id,
      from: daysFromNow(0),
      to: daysFromNow(1),
    });

    expect(summary.days.map((day) => day.sold)).toEqual([1, 2]);
    expect(summary.total).toMatchObject({ sold: 3, roomRevenue: 3 * NIGHT, occupancy: 37.5 });
    expect(summary.channels).toMatchObject([{ channel: 'direct', reservations: 2, nights: 3 }]);
  });

  it('refuses a quantity with more than three decimals', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { folioId } = await inHouse(client, await hotel(client), 1);
    const minibar = await addProduct(org, { name: 'Minibar', price: 5000 });

    await expect(
      client.folio.addCharge({ folioId, productId: minibar.id, quantity: 1.0004 }),
    ).rejects.toMatchObject({ status: 400 });
    await expect(
      client.folio.addCharge({ folioId, productId: minibar.id, quantity: 1.5 }),
    ).resolves.toMatchObject({ quantity: 1.5, amount: 7500 });
  });
});
