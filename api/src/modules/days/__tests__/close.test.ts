import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { DAY_CLOSE_JOB } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import {
  type Client,
  clientAs,
  daysFromNow,
  guest,
  hotel,
  newOrg,
  NIGHT,
  stayOf,
} from '#/test/helpers.ts';
import { JOB_TOKEN, runJob, serveApi } from '#/test/jobs.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof Sdk>()),
  verifyCoreJob: async (authorization: string | undefined, body: string) => {
    if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

    return PluginJobDelivery.parse(JSON.parse(body));
  },
}));

serveApi();

afterEach(() => {
  vi.useRealTimers();
});

/** Sets the clock to a UTC time on a day computed before the clock moved. */
const at = (day: string, time: string) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(`${day}T${time}:00Z`));
};

/** Moves a reservation's dates, as if the guest had been due before today. */
const backdate = (org: string, id: string, checkIn: number, checkOut: number) =>
  withOrg(org, (tx) =>
    tx.execute(
      sql`update pms_reservations set check_in = ${daysFromNow(checkIn)}, check_out = ${daysFromNow(checkOut)} where id = ${id}`,
    ),
  );

/** A hotel whose day closes at midnight, so yesterday is always closable, and a guest due yesterday who never came. */
const missedArrival = async (client: Client, org: string, autoNoShow: boolean) => {
  const place = await hotel(client, 1);

  await client.settings.update({ propertyId: place.property.id, dayClosesAt: '00:00', autoNoShow });

  const reservation = await client.reservation.create({
    ...stayOf(place, 1, 3),
    guests: [guest],
    confirm: true,
  });

  await backdate(org, reservation.id, -1, 1);

  return { place, reservation };
};

const closedDays = (client: Client, propertyId: string) =>
  client.day.list({ propertyId, from: daysFromNow(-30), to: daysFromNow(0) });

describe('closing the day', () => {
  it('uses each property’s hour and auto no-show choice', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const first = await missedArrival(client, org, true);
    const second = await missedArrival(client, org, true);
    const today = daysFromNow(0);
    const yesterday = daysFromNow(-1);

    await client.settings.update({
      propertyId: second.place.property.id,
      dayClosesAt: '08:00',
      autoNoShow: false,
    });

    at(today, '05:00');
    await runJob(org, DAY_CLOSE_JOB);
    expect((await closedDays(client, first.place.property.id)).days[0]?.day).toBe(yesterday);
    expect((await closedDays(client, second.place.property.id)).days[0]?.day).not.toBe(yesterday);
    await expect(client.reservation.get({ id: first.reservation.id })).resolves.toMatchObject({
      status: 'no_show',
    });

    at(today, '09:00');
    await runJob(org, DAY_CLOSE_JOB);
    expect((await closedDays(client, second.place.property.id)).days[0]?.day).toBe(yesterday);
    await expect(client.reservation.get({ id: second.reservation.id })).resolves.toMatchObject({
      status: 'confirmed',
    });
  });

  it('closes yesterday on its own, marks the guest who never came and keeps the figures', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { place, reservation } = await missedArrival(client, org, true);

    expect(await runJob(org, DAY_CLOSE_JOB)).toBe(204);

    expect((await client.reservation.get({ id: reservation.id })).status).toBe('no_show');

    const folio = await client.folio.get({
      id: (await client.reservation.get({ id: reservation.id })).folio.id,
    });

    expect(folio.items).toMatchObject([
      { description: 'No-show fee', amount: NIGHT, serviceDate: daysFromNow(-1) },
    ]);

    expect(await closedDays(client, place.property.id)).toMatchObject({
      currency: 'MNT',
      days: [{ day: daysFromNow(-1), rooms: 1, noShows: 1, revenue: NIGHT, arrivals: 0 }],
    });
  });

  it('leaves the guest to the desk when the hotel does not mark no-shows', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { place, reservation } = await missedArrival(client, org, false);

    await runJob(org, DAY_CLOSE_JOB);

    expect((await client.reservation.get({ id: reservation.id })).status).toBe('confirmed');
    expect((await closedDays(client, place.property.id)).days).toMatchObject([
      { day: daysFromNow(-1), noShows: 0 },
    ]);
  });

  it('closes each day once, starting from the latest rather than all of history', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { place } = await missedArrival(client, org, false);

    await runJob(org, DAY_CLOSE_JOB);
    await runJob(org, DAY_CLOSE_JOB);

    expect((await closedDays(client, place.property.id)).days.map(({ day }) => day)).toEqual([
      daysFromNow(-1),
    ]);
  });

  it('locks a closed day: its charges stay, and a correction posts on a later day', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { reservation } = await missedArrival(client, org, true);

    await runJob(org, DAY_CLOSE_JOB);

    const folioId = (await client.reservation.get({ id: reservation.id })).folio.id;
    const [fee] = (await client.folio.get({ id: folioId })).items;
    const closed = { code: 'DAY_CLOSED', data: { closedThrough: daysFromNow(-1) } };

    await expect(
      client.folio.voidItem({ itemId: fee?.id ?? '', reason: 'Waived' }),
    ).rejects.toMatchObject(closed);
    await expect(
      client.folio.addCharge({
        folioId,
        description: 'Minibar',
        unitPrice: 5_000,
        sourceType: 'pos',
        sourceId: 'late-minibar',
        serviceDate: daysFromNow(-1),
      }),
    ).rejects.toMatchObject(closed);
    await expect(
      client.folio.adjust({ folioId, kind: 'discount', description: 'Waived', amount: NIGHT }),
    ).resolves.toMatchObject({ serviceDate: daysFromNow(0) });
    await expect(
      client.folio.addCharge({
        folioId,
        description: 'Minibar',
        unitPrice: 5_000,
        sourceType: 'pos',
        sourceId: 'minibar-today',
      }),
    ).resolves.toMatchObject({ serviceDate: daysFromNow(0) });
  });

  it("waits for the closing hour in the property's zone before closing yesterday", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const [today, yesterday, before] = [daysFromNow(0), daysFromNow(-1), daysFromNow(-2)];

    await client.settings.update({ propertyId: place.property.id, dayClosesAt: '04:00' });

    at(today, '03:59');
    await runJob(org, DAY_CLOSE_JOB);
    at(today, '04:00');
    await runJob(org, DAY_CLOSE_JOB);

    expect((await closedDays(client, place.property.id)).days.map(({ day }) => day)).toEqual([
      yesterday,
      before,
    ]);
  });

  it('catches up on the latest week only after the job missed days', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const days = Array.from({ length: 12 }, (_, back) => daysFromNow(-back));

    await client.settings.update({ propertyId: place.property.id, dayClosesAt: '00:00' });

    at(days[10] ?? '', '05:00');
    await runJob(org, DAY_CLOSE_JOB);
    at(days[0] ?? '', '05:00');
    await runJob(org, DAY_CLOSE_JOB);

    expect((await closedDays(client, place.property.id)).days.map(({ day }) => day)).toEqual([
      ...days.slice(1, 8),
      days[11],
    ]);
  });

  it("keeps the day's sales, money and guest moves", async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const [today, tomorrow] = [daysFromNow(0), daysFromNow(1)];

    await client.settings.update({ propertyId: place.property.id, dayClosesAt: '00:00' });

    const staying = await client.reservation.create({
      ...stayOf(place, 0, 2),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: staying.id });
    const folioId = (await client.reservation.get({ id: staying.id })).folio.id;

    await client.payment.record({ folioId, method: 'cash', amount: 30_000 });

    at(tomorrow, '00:30');
    await runJob(org, DAY_CLOSE_JOB);

    expect((await closedDays(client, place.property.id)).days).toEqual([
      expect.objectContaining({
        day: today,
        rooms: 2,
        sold: 1,
        roomRevenue: NIGHT,
        revenue: NIGHT,
        paid: 30_000,
        arrivals: 1,
        departures: 0,
        noShows: 0,
      }),
    ]);
  });

  it('closes the property day during a night shift and preserves both actual handover times', async () => {
    const org = newOrg();
    const owner = clientAs(org);
    const night = clientAs(org, ['pms.drawer.work'], 'night');
    const morning = clientAs(org, ['pms.drawer.work'], 'morning');
    const { property } = await hotel(owner);
    const propertyId = property.id;
    const firstDay = '2026-01-14';
    const secondDay = '2026-01-15';

    await owner.property.update({ id: propertyId, timezone: 'Asia/Ulaanbaatar' });
    at(firstDay, '15:00'); // 23:00 at reception

    const start = await night.drawer.open({
      propertyId,
      amount: 90,
      requestId: crypto.randomUUID(),
    });

    at(firstDay, '20:10'); // 04:10 the next day
    expect(await runJob(org, DAY_CLOSE_JOB)).toBe(204);
    const daily = { propertyId, from: firstDay, to: firstDay };
    const closed = await owner.day.list(daily);
    expect(closed.days).toMatchObject([{ day: firstDay }]);
    const request = { propertyId, shiftId: start.id, amount: 90 };
    const { shift } = await night.drawer.current({ propertyId });
    expect(shift).toMatchObject({ id: start.id, submittedAt: null });

    at(firstDay, '22:00'); // 06:00
    await night.drawer.submit({ ...request, revision: shift?.revision ?? -1 });
    at(firstDay, '22:15'); // the next receptionist arrives 15 minutes later
    const pending = await morning.drawer.current({ propertyId });

    const next = await morning.drawer.accept({
      ...request,
      revision: pending.shift?.revision ?? -1,
    });

    const prior = await owner.drawer.day({ propertyId, day: '2026-01-13' });
    expect(prior.shifts).toEqual([]);
    expect(prior.trackingStartedAt).toEqual(new Date('2026-01-14T15:00:00Z'));
    const report = await owner.drawer.day({ propertyId, day: firstDay });
    expect(report.shifts).toMatchObject([
      {
        id: start.id,
        holderId: 'night',
        submittedAt: new Date('2026-01-14T22:00:00Z'),
        acceptedAt: new Date('2026-01-14T22:15:00Z'),
        acceptedBy: 'morning',
        expectedCash: 90,
      },
    ]);
    expect(
      (await owner.drawer.day({ propertyId, day: secondDay })).shifts.map(({ id }) => id),
    ).toEqual([start.id, next.id]);
    expect(await owner.day.list(daily)).toEqual(closed);
  });

  it('refuses a closing hour after noon and a report over a year', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    await expect(
      client.settings.update({ propertyId: place.property.id, dayClosesAt: '12:01' }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(
      client.settings.update({ propertyId: place.property.id, dayClosesAt: '12:00' }),
    ).resolves.toMatchObject({
      dayClosesAt: '12:00',
    });
    await expect(
      client.day.list({
        propertyId: place.property.id,
        from: daysFromNow(-400),
        to: daysFromNow(0),
      }),
    ).rejects.toMatchObject({ code: 'TOO_MANY_DAYS' });
  });
});
