import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { bookingOf, connectedHotel, deliverRevision, revisionFor } from '#/test/channels.ts';
import { fakeChannex } from '#/test/fake-channex.ts';
import { clientAs, newOrg } from '#/test/helpers.ts';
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

describe('a booking the OTA collected for, changed again and again', () => {
  it('keeps the folio paid what the OTA holds, refunding the newest payment first', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const connected = await connectedHotel(client, org);
    const propertyId = connected.place.property.id;
    await client.drawer.open({ propertyId, amount: 100, requestId: crypto.randomUUID() });
    const first = revisionFor(connected, { rooms: [{ from: 10, to: 12 }], prepaid: true });
    const roomId = first.rooms[0]?.booking_room_id;

    await deliverRevision(address(), org, connected, first);

    const id = (await bookingOf(client, connected, first)).reservations[0]?.id ?? '';

    /** Sends the booking for nights 10 to `to` (or cancelled with `fee`); what the folio holds. */
    const revise = async (step: number, to: number, fee?: number) => {
      await deliverRevision(
        address(),
        org,
        connected,
        revisionFor(connected, {
          bookingId: first.booking_id,
          status: fee === undefined ? 'modified' : 'cancelled',
          rooms: [{ from: 10, to, roomId }],
          prepaid: true,
          fee,
          minutesLater: step,
        }),
      );

      const reservation = await client.reservation.get({ id });
      const folio = await client.folio.get({ id: reservation.folio.id });

      return {
        payments: folio.payments
          .map(({ paidAmount, refundedAmount }) => [paidAmount, refundedAmount])
          .toSorted(([a = 0], [b = 0]) => a - b),
        totals: folio.totals,
      };
    };

    await expect(revise(1, 14)).resolves.toMatchObject({
      payments: [
        [200_000, 0],
        [200_000, 0],
      ],
      totals: { paid: 400_000, refunded: 0 },
    });
    await expect(revise(2, 13)).resolves.toMatchObject({
      totals: { paid: 400_000, refunded: 100_000, balance: -300_000 },
    });
    await expect(revise(3, 14)).resolves.toMatchObject({
      totals: { paid: 500_000, refunded: 100_000, balance: -400_000 },
    });
    await expect(revise(4, 14, 0)).resolves.toMatchObject({
      totals: { charges: 0, paid: 500_000, refunded: 500_000, balance: 0 },
    });
    expect((await client.drawer.current({ propertyId })).shift).toMatchObject({
      balance: 100,
      revision: 0,
    });
  });
});
