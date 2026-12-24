import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { type AnyProcedure, call } from '@orpc/server';
import { sql } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { DAY_CLOSE_JOB } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { router } from '#/router.ts';
import { estate } from '#/test/estate.ts';
import {
  ALL,
  type Client,
  daysFromNow,
  guest,
  type Hotel,
  memberAs,
  newOrg,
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

const CHANGED: Omit<Parameters<Client['settings']['update']>[0], 'propertyId'> = {
  reservationPrefix: 'SH',
  reservationNumberFormat: '{prefix}{number}',
  reservationNumberDigits: 6,
  folioPrefix: 'SF',
  maintenancePrefix: 'SM',
  checkPrefix: 'SC',
  holdMinutes: 45,
  checkInTime: '15:00',
  checkOutTime: '11:00',
  taxPercent: 10,
  taxIncluded: false,
  requireInspection: true,
  settleAtCheckOut: false,
  noShowCharge: 'full',
  occupancyBase: 'all',
  dayClosesAt: '06:00',
  autoNoShow: true,
  cancellationPolicy: [{ withinDays: 2, penaltyPercent: 50 }],
  paymentMethods: ['cash'],
  requiredGuestDetails: ['phone'],
};

/** A guest due yesterday who never came, in a property whose day already closed. */
const missedArrival = async (client: Client, org: string, place: Hotel) => {
  const reservation = await client.reservation.create({
    ...stayOf(place, 1, 3),
    guests: [guest],
    confirm: true,
  });

  await withOrg(org, (tx) =>
    tx.execute(
      sql`update pms_reservations set check_in = ${daysFromNow(-1)}, check_out = ${daysFromNow(1)} where id = ${reservation.id}`,
    ),
  );

  return reservation;
};

describe('per-property settings', () => {
  it('settings.update for A leaves B unchanged', async () => {
    const { owner, a, b } = await estate();
    const before = await owner.settings.get({ propertyId: b.property.id });

    await expect(
      owner.settings.update({ propertyId: a.property.id, ...CHANGED }),
    ).resolves.toMatchObject({ ...CHANGED, propertyId: a.property.id });

    expect(await owner.settings.get({ propertyId: a.property.id })).toMatchObject({
      ...CHANGED,
      propertyName: a.property.name,
      propertyCurrency: 'MNT',
    });
    expect(await owner.settings.get({ propertyId: b.property.id })).toEqual(before);
  });

  it('settings.get without propertyId is refused', async () => {
    const org = newOrg();

    await estate(org);

    const get: AnyProcedure = router.settings.get;

    await expect(
      call(get, {}, { context: { member: memberAs(org, ALL, `owner-${org}`, 'owner') } }),
    ).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
  });

  it('property create and update refuse the settings they no longer carry', async () => {
    const org = newOrg();
    const { a } = await estate(org);
    const context = { context: { member: memberAs(org, ALL, `owner-${org}`, 'owner') } };
    const create: AnyProcedure = router.property.create;
    const update: AnyProcedure = router.property.update;
    const fresh = { code: 'NEW', name: 'New', timezone: 'UTC', currency: 'MNT' };

    await expect(call(create, { ...fresh, holdMinutes: 45 }, context)).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(
      call(update, { id: a.property.id, name: 'Renamed', checkInTime: '15:00' }, context),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('a new property starts with built-in defaults', async () => {
    const { owner, a } = await estate();

    expect(await owner.settings.get({ propertyId: a.property.id })).toMatchObject({
      propertyId: a.property.id,
      holdMinutes: 30,
      reservationPrefix: 'RS',
      folioPrefix: 'FO',
      maintenancePrefix: 'MO',
      checkPrefix: 'CH',
    });
  });

  it('a member of another property may neither read nor change its settings', async () => {
    const { a, b } = await estate();

    await expect(a.staff.settings.get({ propertyId: b.property.id })).rejects.toMatchObject({
      code: 'PROPERTY_ACCESS',
    });
    await expect(
      a.staff.settings.update({ propertyId: b.property.id, holdMinutes: 10 }),
    ).rejects.toMatchObject({ code: 'PROPERTY_ACCESS' });
    await expect(a.staff.settings.usage({ propertyId: b.property.id })).rejects.toMatchObject({
      code: 'PROPERTY_ACCESS',
    });
  });

  it("day close uses each property's dayClosesAt", async () => {
    const { org, owner, a, b } = await estate();

    // The close marks the missed arrivals no-show, so no check holds either day.
    await owner.settings.update({
      propertyId: a.property.id,
      dayClosesAt: '00:00',
      autoNoShow: true,
    });
    await owner.settings.update({
      propertyId: b.property.id,
      dayClosesAt: '08:00',
      autoNoShow: true,
    });
    await missedArrival(owner, org, a);
    await missedArrival(owner, org, b);

    const today = daysFromNow(0);

    const lastClosed = async (place: Hotel) =>
      (
        await owner.day.list({
          propertyId: place.property.id,
          from: daysFromNow(-30),
          to: today,
        })
      ).days[0]?.day;

    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date(`${today}T05:00:00Z`));
    await runJob(org, DAY_CLOSE_JOB);

    expect(await lastClosed(a)).toBe(daysFromNow(-1));
    expect(await lastClosed(b)).not.toBe(daysFromNow(-1));
  });

  it('check-out settles per property settleAtCheckOut', async () => {
    const { owner, a, b } = await estate();

    await owner.settings.update({ propertyId: a.property.id, settleAtCheckOut: true });
    await owner.settings.update({ propertyId: b.property.id, settleAtCheckOut: false });

    const checkedIn = async (place: Hotel) => {
      const reservation = await owner.reservation.create({
        ...stayOf(place, 0, 1),
        roomId: place.rooms[0]?.id,
        guests: [guest],
        confirm: true,
      });

      return owner.stay.checkIn({ reservationId: reservation.id });
    };

    const inA = await checkedIn(a);
    const inB = await checkedIn(b);

    await expect(owner.stay.checkOut({ id: inA.id })).rejects.toMatchObject({
      code: 'BALANCE_DUE',
    });
    await expect(owner.stay.checkOut({ id: inB.id })).resolves.toMatchObject({
      status: 'checked_out',
    });
  });
});

describe('foreign cash currencies', () => {
  it('turns on foreign cash currencies', async () => {
    const { owner, a } = await estate();
    const propertyId = a.property.id;

    expect(await owner.settings.get({ propertyId })).toMatchObject({ cashCurrencies: [] });

    await owner.settings.update({ propertyId, cashCurrencies: ['USD', 'EUR', 'USD'] });

    expect(await owner.settings.get({ propertyId })).toMatchObject({
      cashCurrencies: ['USD', 'EUR'],
    });
  });

  it('refuses the property currency as a foreign one', async () => {
    const { owner, a } = await estate();

    await expect(
      owner.settings.update({ propertyId: a.property.id, cashCurrencies: ['MNT'] }),
    ).rejects.toMatchObject({ code: 'SAME_CURRENCY' });
  });

  it('refuses a code that is not three capital letters', async () => {
    const { owner, a } = await estate();

    await expect(
      owner.settings.update({ propertyId: a.property.id, cashCurrencies: ['usd'] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});
