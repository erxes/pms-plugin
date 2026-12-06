import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { bookingOf, connectedHotel, deliverRevision, revisionFor } from '#/test/channels.ts';
import { fakeChannex } from '#/test/fake-channex.ts';
import { type Client, clientAs, newOrg } from '#/test/helpers.ts';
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

const setUp = async () => {
  const org = newOrg();
  const client = clientAs(org);

  return { org, client, connected: await connectedHotel(client, org) };
};

/** What a reservation's folio holds: its fees, the OTA's payments and the totals. */
const folioOf = async (client: Client, reservationId: string) => {
  const reservation = await client.reservation.get({ id: reservationId });
  const folio = await client.folio.get({ id: reservation.folio.id });

  return {
    fees: folio.items
      .filter((item) => item.kind === 'fee' && !item.voidedAt)
      .map(({ sourceType, amount }) => ({ sourceType, amount })),
    payments: folio.payments.map(({ method, paidAmount, refundedAmount, reference }) => ({
      method,
      paidAmount,
      refundedAmount,
      reference,
    })),
    totals: folio.totals,
  };
};

describe('a booking the OTA cancels', () => {
  it('cancels its reservation with the OTA’s fee, not the rate plan’s', async () => {
    const { org, client, connected } = await setUp();

    await client.ratePlan.update({
      id: connected.place.plan.id,
      cancellationPolicy: [{ withinDays: 365, penaltyPercent: 100 }],
    });

    const booked = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

    await deliverRevision(address(), org, connected, booked);

    const cancelled = revisionFor(connected, {
      bookingId: booked.booking_id,
      status: 'cancelled',
      rooms: [{ from: 10, to: 12 }],
      fee: 50_000,
      minutesLater: 1,
    });

    await deliverRevision(address(), org, connected, cancelled);

    const booking = await bookingOf(client, connected, booked);

    expect(booking).toMatchObject({ status: 'cancelled', state: 'applied' });
    expect(booking.reservations).toEqual([expect.objectContaining({ status: 'cancelled' })]);
    await expect(folioOf(client, booking.reservations[0]?.id ?? '')).resolves.toMatchObject({
      fees: [{ sourceType: 'cancellation_fee', amount: 50_000 }],
      totals: { charges: 50_000, balance: 50_000 },
    });
  });

  it('splits its fee over the rooms by their price', async () => {
    const { org, client, connected } = await setUp();

    const rooms = [
      { from: 10, to: 12 },
      { from: 12, to: 13 },
    ];

    const booked = revisionFor(connected, { rooms });

    await deliverRevision(address(), org, connected, booked);
    await deliverRevision(
      address(),
      org,
      connected,
      revisionFor(connected, {
        bookingId: booked.booking_id,
        status: 'cancelled',
        rooms,
        fee: 90_000,
        minutesLater: 1,
      }),
    );

    const { reservations } = await bookingOf(client, connected, booked);

    const fees = await Promise.all(
      reservations.map(async ({ id }) => (await folioOf(client, id)).fees),
    );

    expect(reservations.map(({ status }) => status)).toEqual(['cancelled', 'cancelled']);
    expect(fees).toEqual([
      [{ sourceType: 'cancellation_fee', amount: 60_000 }],
      [{ sourceType: 'cancellation_fee', amount: 30_000 }],
    ]);
  });
});

describe('a booking the OTA collected', () => {
  it('shows the OTA’s payment, follows its changes and keeps only the fee on cancellation', async () => {
    const { org, client, connected } = await setUp();
    const rooms = [{ from: 10, to: 12 }];
    const booked = revisionFor(connected, { rooms, prepaid: true });
    const reference = booked.ota_reservation_code;

    await deliverRevision(address(), org, connected, booked);

    const { reservations } = await bookingOf(client, connected, booked);
    const id = reservations[0]?.id ?? '';

    await expect(folioOf(client, id)).resolves.toMatchObject({
      payments: [{ method: 'ota', paidAmount: 200_000, refundedAmount: 0, reference }],
      totals: { paid: 200_000, balance: -200_000 },
    });

    await deliverRevision(
      address(),
      org,
      connected,
      revisionFor(connected, {
        bookingId: booked.booking_id,
        status: 'modified',
        rooms: [{ from: 10, to: 13 }],
        prepaid: true,
        minutesLater: 1,
      }),
    );

    await expect(folioOf(client, id)).resolves.toMatchObject({
      totals: { paid: 300_000, refunded: 0, balance: -300_000 },
    });

    await deliverRevision(
      address(),
      org,
      connected,
      revisionFor(connected, {
        bookingId: booked.booking_id,
        status: 'cancelled',
        rooms: [{ from: 10, to: 13 }],
        prepaid: true,
        fee: 50_000,
        minutesLater: 2,
      }),
    );

    await expect(folioOf(client, id)).resolves.toMatchObject({
      fees: [{ sourceType: 'cancellation_fee', amount: 50_000 }],
      totals: { charges: 50_000, paid: 300_000, refunded: 250_000, balance: 0 },
    });
  });
});
