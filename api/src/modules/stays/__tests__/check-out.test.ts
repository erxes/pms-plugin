import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import {
  ALL,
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

const checkedIn = async (client: Client, checkOut: { time?: string; settle?: boolean }) => {
  const place = await hotel(client, 1);

  await client.settings.update({
    propertyId: place.property.id,
    checkOutTime: checkOut.time,
    settleAtCheckOut: checkOut.settle,
  });

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 1),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  const stay = await client.stay.checkIn({ reservationId: reservation.id });

  return { place, reservation, stay };
};

afterEach(() => {
  vi.useRealTimers();
});

describe('check-out', () => {
  it.each([{ settleAtCheckOut: true }, { settleAtCheckOut: false }])(
    'lets the desk check out without permission to waive settlement ($settleAtCheckOut)',
    async ({ settleAtCheckOut }) => {
      const org = newOrg();
      const client = clientAs(org);
      const { reservation, stay } = await checkedIn(client, { settle: settleAtCheckOut });
      const { folio } = await client.reservation.get({ id: reservation.id });

      if (settleAtCheckOut) {
        await client.payment.record({ folioId: folio.id, method: 'cash', amount: NIGHT });
      }

      const desk = clientAs(
        org,
        ALL.filter((action) => action !== PERMISSIONS.folioClose),
      );

      await expect(desk.stay.checkOut({ id: stay.id })).resolves.toMatchObject({
        status: 'checked_out',
      });
      await expect(client.folio.get({ id: folio.id })).resolves.toMatchObject({
        status: settleAtCheckOut ? 'closed' : 'open',
        totals: { balance: settleAtCheckOut ? 0 : NIGHT },
      });
    },
  );

  it('makes the cleaning task already waiting on the room its departure clean, not a second task', async () => {
    const client = clientAs(newOrg());
    const { place, stay } = await checkedIn(client, { time: '12:00' });
    const roomId = place.rooms[0]?.id ?? '';

    const stayover = await client.housekeeping.create({
      propertyId: place.property.id,
      roomId,
      type: 'stayover',
      priority: 'high',
    });

    await client.stay.checkOut({ id: stay.id, leaveBalance: true });

    const { items } = await client.housekeeping.list({ propertyId: place.property.id });

    expect(items).toMatchObject([
      { id: stayover.id, type: 'checkout', priority: 'high', status: 'open', stayId: stay.id },
    ]);
  });

  it('adds a departure clean when the earlier task on the room was already cleaned', async () => {
    const client = clientAs(newOrg());
    const { place, stay } = await checkedIn(client, { time: '12:00' });
    const roomId = place.rooms[0]?.id ?? '';

    const stayover = await client.housekeeping.create({
      propertyId: place.property.id,
      roomId,
      type: 'stayover',
    });

    await client.housekeeping.start({ id: stayover.id });
    await client.housekeeping.complete({ id: stayover.id });
    await client.stay.checkOut({ id: stay.id, leaveBalance: true });

    const { items } = await client.housekeeping.list({
      propertyId: place.property.id,
      statuses: ['open'],
    });

    expect(items).toMatchObject([{ type: 'checkout', stayId: stay.id }]);
    expect(items[0]?.id).not.toBe(stayover.id);
    await expect(client.housekeeping.get({ id: stayover.id })).resolves.toMatchObject({
      type: 'stayover',
    });
  });

  it.each([
    { day: 1, time: '12:00', late: false },
    { day: 1, time: '12:01', late: true },
    { day: 2, time: '09:00', late: true },
  ])('records late=$late at $time on day $day', async ({ day, time, late }) => {
    const org = newOrg();
    const client = clientAs(org);
    const { stay } = await checkedIn(client, { time: '12:00' });
    const checkout = new Date(`${daysFromNow(day)}T${time}:00Z`);

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(checkout);

    await client.stay.checkOut({ id: stay.id, leaveBalance: true });
    const events = await eventsOf(org);

    expect(events.find((event) => event.type === 'pms.stay.checked_out')?.payload).toMatchObject({
      late,
      checkedOutAt: checkout.toISOString(),
    });
  });
});
