import { describe, expect, it } from 'vite-plus/test';
import { addProduct } from '#/test/fake-core.ts';
import { clientAs, daysFromNow, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';
import { weekdayOf } from '#/lib/dates.ts';

/** A hotel whose massage is open 08:00 to 18:30 and whose bar is open 18:00 to 02:00, one guest in. */
const inHouse = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);

  const line = async (name: string, opensAt: string, closesAt: string) =>
    client.service.create({
      propertyId: place.property.id,
      productId: (await addProduct(org, { name, kind: 'service', price: 8_000_000 })).id,
      opensAt,
      closesAt,
    });

  const massage = await line('Massage', '08:00', '18:30');
  const bar = await line('Bar', '18:00', '02:00');

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  return { org, client, massage, bar, reservation };
};

const at = (day: number, time: string) => new Date(`${daysFromNow(day)}T${time}:00Z`);

describe('what an order may ask for', () => {
  it('uses weekly hours and carries an overnight window into the next day', async () => {
    const { org, client, bar, reservation } = await inHouse();
    const window = { opensAt: '18:00', closesAt: '02:00' };

    const weeklyHours = Array.from({ length: 7 }, (_, day) =>
      day === weekdayOf(daysFromNow(1)) ? window : null,
    );

    const change = { id: bar.id, weeklyHours };

    const order = (day: number, time: string) =>
      client.serviceOrder.create({
        reservationId: reservation.id,
        serviceId: bar.id,
        wantedAt: at(day, time),
      });

    await client.service.update(change);
    await expect(client.service.get({ id: bar.id })).resolves.toMatchObject({ weeklyHours });
    await expect(clientAs(newOrg()).service.get({ id: bar.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      clientAs(org, ['pms.view', 'pms.service.view']).service.update(change),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });

    await expect(order(1, '01:30')).rejects.toMatchObject({ code: 'SERVICE_CLOSED' });
    await expect(order(1, '18:00')).resolves.toMatchObject({ status: 'requested' });
    await expect(order(1, '22:00')).resolves.toMatchObject({ status: 'requested' });
    await expect(order(2, '02:00')).resolves.toMatchObject({ status: 'requested' });
    await expect(order(2, '18:00')).rejects.toMatchObject({ code: 'SERVICE_CLOSED' });
  });

  it('honours a daytime weekly window without carrying it into the next day', async () => {
    const { client, massage, reservation } = await inHouse();
    const day = weekdayOf(daysFromNow(1));

    const order = (offset: number, time: string) =>
      client.serviceOrder.create({
        reservationId: reservation.id,
        serviceId: massage.id,
        wantedAt: at(offset, time),
      });

    const setHours = async (opensAt: string | null, closesAt: string | null) =>
      client.service.update({
        id: massage.id,
        weeklyHours: Array.from({ length: 7 }, (_, weekday) =>
          weekday === day ? { opensAt, closesAt } : null,
        ),
      });

    await setHours('09:00', '17:00');
    await expect(order(1, '08:59')).rejects.toMatchObject({ code: 'SERVICE_CLOSED' });
    await expect(order(1, '09:00')).resolves.toMatchObject({ status: 'requested' });
    await expect(order(1, '17:01')).rejects.toMatchObject({ code: 'SERVICE_CLOSED' });
    await expect(order(2, '08:30')).rejects.toMatchObject({ code: 'SERVICE_CLOSED' });
    await setHours('09:00', '09:00');
    await expect(order(1, '09:00')).resolves.toMatchObject({ status: 'requested' });
    await expect(order(1, '09:01')).rejects.toMatchObject({ code: 'SERVICE_CLOSED' });
  });

  it('takes a wanted time during the stay and in the service hours', async () => {
    const { client, massage, bar, reservation } = await inHouse();

    const order = (serviceId: string, wantedAt: Date) =>
      client.serviceOrder.create({ reservationId: reservation.id, serviceId, wantedAt });

    await expect(order(massage.id, at(1, '08:00'))).resolves.toMatchObject({ status: 'requested' });
    await expect(order(massage.id, at(1, '10:00'))).resolves.toMatchObject({ status: 'requested' });
    await expect(order(massage.id, at(2, '18:30'))).resolves.toMatchObject({ status: 'requested' });
    await expect(order(bar.id, at(1, '23:30'))).resolves.toMatchObject({ status: 'requested' });
    await expect(order(bar.id, at(1, '01:30'))).resolves.toMatchObject({ status: 'requested' });

    await expect(order(massage.id, at(1, '03:00'))).rejects.toMatchObject({
      code: 'SERVICE_CLOSED',
      data: { opensAt: '08:00', closesAt: '18:30' },
    });
    await expect(order(bar.id, at(1, '12:00'))).rejects.toMatchObject({ code: 'SERVICE_CLOSED' });

    for (const day of [-1, 3]) {
      await expect(order(massage.id, at(day, '10:00'))).rejects.toMatchObject({
        code: 'OUTSIDE_STAY',
        data: { checkIn: daysFromNow(0), checkOut: daysFromNow(2) },
      });
    }
  });

  it('takes a duration of a day at most', async () => {
    const { client, massage, reservation } = await inHouse();
    const request = { reservationId: reservation.id, serviceId: massage.id };

    await expect(
      client.serviceOrder.create({ ...request, durationMinutes: 1440 }),
    ).resolves.toMatchObject({ durationMinutes: 1440 });
    await expect(
      client.serviceOrder.create({ ...request, durationMinutes: 1441 }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('stops showing a charge that was voided on the folio', async () => {
    const { client, massage, reservation } = await inHouse();

    const order = await client.serviceOrder.create({
      reservationId: reservation.id,
      serviceId: massage.id,
    });

    const done = await client.serviceOrder.complete({ id: order.id });

    await expect(client.serviceOrder.get({ id: order.id })).resolves.toMatchObject({
      chargedAmount: 8_000_000,
    });

    await client.folio.voidItem({ itemId: done.folioItemId ?? '', reason: 'Guest complained' });

    await expect(client.serviceOrder.get({ id: order.id })).resolves.toMatchObject({
      status: 'done',
      chargedAmount: null,
    });
  });

  it('lets a member who only sees orders read them, and one who works them change them', async () => {
    const { org, client, massage, reservation } = await inHouse();
    const viewer = clientAs(org, ['pms.view', 'pms.service.view']);
    const request = { reservationId: reservation.id, serviceId: massage.id };
    const order = await client.serviceOrder.create(request);
    const refused = { code: 'NOT_ALLOWED', data: { permission: 'pms.service.work' } };

    await expect(
      viewer.serviceOrder.list({ propertyId: reservation.propertyId }),
    ).resolves.toMatchObject({
      items: [{ id: order.id }],
    });
    await expect(viewer.serviceOrder.get({ id: order.id })).resolves.toMatchObject({
      id: order.id,
    });
    await expect(viewer.serviceOrder.create(request)).rejects.toMatchObject(refused);
    await expect(viewer.serviceOrder.accept({ id: order.id })).rejects.toMatchObject(refused);
    await expect(viewer.serviceOrder.complete({ id: order.id })).rejects.toMatchObject(refused);
    await expect(viewer.serviceOrder.cancel({ id: order.id })).rejects.toMatchObject(refused);
    await expect(
      clientAs(org, ['pms.view', 'pms.service.work']).serviceOrder.list({
        propertyId: reservation.propertyId,
      }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED', data: { permission: 'pms.service.view' } });
    await expect(client.serviceOrder.get({ id: order.id })).resolves.toMatchObject({
      status: 'requested',
    });
  });
});
