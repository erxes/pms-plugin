import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import {
  availabilityOn,
  bookingOf,
  connectedHotel,
  deliverRevision,
  revisionFor,
} from '#/test/channels.ts';
import { fakeChannex } from '#/test/fake-channex.ts';
import { clientAs, daysFromNow, eventsOf, hotel, newOrg, stayOf } from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';
import { servedApp } from '#/test/website.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();

  return {
    ...sdk,
    verifyCoreJob: async (authorization: string | undefined, body: string) => {
      if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

      return PluginJobDelivery.parse(JSON.parse(body));
    },
  };
});

fakeChannex();

serveApi();

const address = servedApp();

describe('two OTAs selling the last room together', () => {
  it('takes both, flags the night once and tells every OTA none is left', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const connected = await connectedHotel(client, org);
    const { place } = connected;
    const desk = await client.reservation.create({ ...stayOf(place, 10, 12), confirm: true });
    const booking = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });
    const expedia = revisionFor(connected, { rooms: [{ from: 11, to: 13 }], ota: 'EXP' });

    await deliverRevision(address(), org, connected, booking);
    await deliverRevision(address(), org, connected, expedia);
    await runQueuedJobs(org);

    const taken = await Promise.all([
      bookingOf(client, connected, booking),
      bookingOf(client, connected, expedia),
    ]);

    const ids = taken.map(({ reservations }) => reservations[0]?.id ?? '');

    expect(taken.map(({ state, reservations }) => [state, reservations[0]?.status])).toEqual([
      ['applied', 'confirmed'],
      ['applied', 'confirmed'],
    ]);

    const oversold = await client.inventory.oversold({ propertyId: place.property.id });

    expect(oversold.nights).toEqual([
      { roomTypeId: place.roomType.id, night: daysFromNow(11), short: 1 },
    ]);
    expect(oversold.reservations.map(({ id }) => id).toSorted()).toEqual(
      [desk.id, ...ids].toSorted(),
    );

    const flags = (await eventsOf(org)).filter(({ type }) => type === 'pms.inventory.oversold');

    expect(flags).toHaveLength(1);
    expect(flags[0]?.payload).toMatchObject({
      propertyId: place.property.id,
      roomTypeId: place.roomType.id,
      reservationId: ids[1],
      ota: 'Expedia',
      nights: [daysFromNow(11)],
      short: 1,
    });
    expect([10, 11, 12, 13].map((day) => availabilityOn(connected, daysFromNow(day)))).toEqual([
      0, 0, 1, 2,
    ]);
  });
});

describe('an OTA booking the desk would refuse', () => {
  it('is taken on a night closed after the OTA sold it', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const connected = await connectedHotel(client, org);
    const { place } = connected;
    const booking = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

    await client.restriction.create({
      propertyId: place.property.id,
      dateFrom: daysFromNow(10),
      dateTo: daysFromNow(11),
      stopSell: true,
    });
    await expect(
      client.reservation.create({ ...stayOf(place, 10, 12), confirm: true }),
    ).rejects.toMatchObject({ code: 'CLOSED', data: { field: 'stopSell' } });

    await deliverRevision(address(), org, connected, booking);

    await expect(bookingOf(client, connected, booking)).resolves.toMatchObject({
      state: 'applied',
      issue: null,
      reservations: [{ status: 'confirmed', checkIn: daysFromNow(10), totalAmount: 200_000 }],
    });
  });
});

describe('the oversold nights', () => {
  it('are none for a hotel that sold no more rooms than it has', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);

    await client.reservation.create({ ...stayOf(place, 3, 5), confirm: true });
    await expect(
      client.reservation.create({ ...stayOf(place, 4, 6), confirm: true }),
    ).rejects.toMatchObject({ code: 'NO_AVAILABILITY' });
    await expect(client.inventory.oversold({ propertyId: place.property.id })).resolves.toEqual({
      nights: [],
      reservations: [],
    });
  });

  it('cover 1 to 500 days and need the reservation view', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { property } = await hotel(client);
    const propertyId = property.id;
    const tooMany = { code: 'TOO_MANY_DAYS', data: { max: 500 } };

    await expect(
      client.inventory.oversold({ propertyId, from: daysFromNow(5), to: daysFromNow(5) }),
    ).rejects.toMatchObject(tooMany);
    await expect(
      client.inventory.oversold({ propertyId, from: daysFromNow(0), to: daysFromNow(501) }),
    ).rejects.toMatchObject(tooMany);
    await expect(
      client.inventory.oversold({ propertyId, from: daysFromNow(5), to: daysFromNow(6) }),
    ).resolves.toEqual({ nights: [], reservations: [] });
    await expect(
      client.inventory.oversold({ propertyId, from: daysFromNow(0), to: daysFromNow(500) }),
    ).resolves.toEqual({ nights: [], reservations: [] });
    await expect(
      clientAs(org, [PERMISSIONS.channelView]).inventory.oversold({ propertyId }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });
});
