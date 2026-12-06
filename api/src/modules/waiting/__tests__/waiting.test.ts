import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { clientAs, daysFromNow, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

describe('what waits for staff', () => {
  it('counts each unfinished state, and the desk’s arrivals and departures that are due', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 4);
    const input = { propertyId: place.property.id };
    const room = (index: number) => place.rooms[index]?.id ?? '';

    await expect(client.waiting.counts(input)).resolves.toEqual({
      frontDesk: 0,
      housekeeping: 0,
      maintenance: 0,
      serviceOrders: 0,
      channels: 0,
    });

    const booked = (roomIndex: number, from: number, to: number) =>
      client.reservation.create({
        ...stayOf(place, from, to),
        roomId: room(roomIndex),
        guests: [guest],
        confirm: true,
      });

    // Cleaning: open, started and waiting for inspection count; done and cancelled do not.
    await client.settings.update({ propertyId: place.property.id, requireInspection: true });
    await client.housekeeping.create({ roomId: room(0) });

    const started = await client.housekeeping.create({ roomId: room(1) });
    const inspected = await client.housekeeping.create({ roomId: room(2) });
    const cancelled = await client.housekeeping.create({ roomId: room(3) });

    await client.housekeeping.start({ id: started.id });
    await client.housekeeping.complete({ id: inspected.id });
    await client.housekeeping.cancel({ id: cancelled.id });

    // Faults: open and in progress count, cancelled does not.
    const fault = (description: string) =>
      client.maintenance.create({
        propertyId: place.property.id,
        description,
        plannedStart: daysFromNow(3),
        plannedEnd: daysFromNow(4),
      });

    await fault('Fix the lift');

    const repairing = await fault('Paint the hall');
    const dropped = await fault('Move the sofa');

    await client.maintenance.start({ id: repairing.id });
    await client.maintenance.cancel({ id: dropped.id });

    // The desk: today's arrival counts until checked in, then once its last night is over.
    const arriving = await booked(0, 0, 2);
    await booked(1, 1, 2);

    const product = await addProduct(org, {
      name: 'Massage',
      kind: 'service',
      price: 8_000_000,
      currency: 'MNT',
    });

    const massage = await client.service.create({
      propertyId: place.property.id,
      productId: product.id,
    });

    await expect(client.waiting.counts(input)).resolves.toMatchObject({ frontDesk: 1 });

    await client.stay.checkIn({ reservationId: arriving.id });

    // Service orders: requested and accepted count, cancelled does not.
    const order = () =>
      client.serviceOrder.create({ reservationId: arriving.id, serviceId: massage.id });

    await order();

    const accepted = await order();
    const withdrawn = await order();

    await client.serviceOrder.accept({ id: accepted.id });
    await client.serviceOrder.cancel({ id: withdrawn.id });

    await expect(client.waiting.counts(input)).resolves.toEqual({
      frontDesk: 0,
      housekeeping: 3,
      maintenance: 2,
      serviceOrders: 2,
      channels: 0,
    });

    await withOrg(org, (tx) =>
      tx.execute(
        sql`update pms_reservations set check_in = ${daysFromNow(-1)}, check_out = ${daysFromNow(0)} where id = ${arriving.id}`,
      ),
    );

    await expect(client.waiting.counts(input)).resolves.toMatchObject({ frontDesk: 1 });
  });

  it('leaves out what the member may not see and another organisation’s property', async () => {
    const org = newOrg();
    const place = await hotel(clientAs(org));
    const input = { propertyId: place.property.id };

    await expect(
      clientAs(org, [PERMISSIONS.view, PERMISSIONS.housekeepingView]).waiting.counts(input),
    ).resolves.toEqual({
      frontDesk: null,
      housekeeping: 0,
      maintenance: null,
      serviceOrders: null,
      channels: null,
    });

    await expect(clientAs(newOrg()).waiting.counts(input)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('refuses a member without access to properties', async () => {
    const org = newOrg();
    const place = await hotel(clientAs(org));

    await expect(
      clientAs(org, [PERMISSIONS.housekeepingView]).waiting.counts({
        propertyId: place.property.id,
      }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });
});
