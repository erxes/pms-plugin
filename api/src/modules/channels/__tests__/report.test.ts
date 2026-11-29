import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { connectedHotel, deliverRevision, revisionFor } from '#/test/channels.ts';
import { fakeChannex } from '#/test/fake-channex.ts';
import { clientAs, daysFromNow, newOrg, stayOf } from '#/test/helpers.ts';
import { JOB_TOKEN, serveApi } from '#/test/jobs.ts';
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

/** A hotel that sold on Booking.com, Expedia and at the desk over the next 40 days. */
const soldHotel = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const connected = await connectedHotel(client, org);

  const deliver = (revision: ReturnType<typeof revisionFor>) =>
    deliverRevision(address(), org, connected, revision);

  const cancelled = revisionFor(connected, { rooms: [{ from: 30, to: 31 }] });

  await deliver(
    revisionFor(connected, {
      rooms: [
        { from: 10, to: 12 },
        { from: 10, to: 11, nightly: 50_000 },
      ],
      commission: 25_000,
    }),
  );
  await deliver(revisionFor(connected, { rooms: [{ from: 20, to: 21 }], commission: 15_000 }));
  await deliver(cancelled);
  await deliver(
    revisionFor(connected, {
      bookingId: cancelled.booking_id,
      status: 'cancelled',
      rooms: [{ from: 30, to: 31 }],
      minutesLater: 1,
    }),
  );
  await deliver(
    revisionFor(connected, {
      rooms: [{ from: 12, to: 15, nightly: 150_000 }],
      commission: 67_500,
      ota: 'EXP',
    }),
  );
  await deliver(revisionFor(connected, { rooms: [{ from: 50, to: 52 }], commission: 30_000 }));
  await client.reservation.create({ ...stayOf(connected.place, 5, 7), confirm: true });

  return { org, client, propertyId: connected.place.property.id };
};

describe('the channel report', () => {
  it('shows each OTA’s reservations, nights, revenue, commission, ADR and cancellations', async () => {
    const { client, propertyId } = await soldHotel();

    const report = await client.report.channels({
      propertyId,
      from: daysFromNow(0),
      to: daysFromNow(40),
    });

    expect(report).toEqual({
      currency: 'MNT',
      channels: [
        {
          channel: 'ota',
          ota: 'EXP',
          otaName: 'Expedia',
          reservations: 1,
          nights: 3,
          revenue: 450_000,
          commission: 67_500,
          adr: 150_000,
          netAdr: 127_500,
          cancelled: 0,
          noShows: 0,
        },
        {
          channel: 'ota',
          ota: 'BDC',
          otaName: 'Booking.com',
          reservations: 3,
          nights: 4,
          revenue: 350_000,
          commission: 40_000,
          adr: 87_500,
          netAdr: 77_500,
          cancelled: 1,
          noShows: 0,
        },
        {
          channel: 'direct',
          ota: null,
          otaName: null,
          reservations: 1,
          nights: 2,
          revenue: 200_000,
          commission: 0,
          adr: 100_000,
          netAdr: 100_000,
          cancelled: 0,
          noShows: 0,
        },
      ],
    });
  });

  it('counts a stay by its arrival and covers 1 to 366 days', async () => {
    const { org, client, propertyId } = await soldHotel();

    const later = await client.report.channels({
      propertyId,
      from: daysFromNow(41),
      to: daysFromNow(60),
    });

    expect(later.channels).toEqual([
      expect.objectContaining({ ota: 'BDC', reservations: 1, nights: 2, commission: 30_000 }),
    ]);
    await expect(
      client.report.channels({ propertyId, from: daysFromNow(0), to: daysFromNow(366) }),
    ).rejects.toMatchObject({ code: 'TOO_MANY_DAYS', data: { max: 366 } });
    await expect(
      clientAs(org, [PERMISSIONS.channelView]).report.channels({
        propertyId,
        from: daysFromNow(0),
        to: daysFromNow(1),
      }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });
});
