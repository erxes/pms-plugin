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

type Rooms = Parameters<typeof revisionFor>[1]['rooms'];

/** A hotel with an OTA booking for `rooms`; `revise` sends a later revision of it. */
const booked = async (rooms: Rooms) => {
  const org = newOrg();
  const client = clientAs(org);
  const connected = await connectedHotel(client, org);
  const first = revisionFor(connected, { rooms });

  await deliverRevision(address(), org, connected, first);

  const revise = (
    status: 'modified' | 'cancelled',
    changed: Rooms,
    { fee = 0, minutesLater = 1 } = {},
  ) =>
    deliverRevision(
      address(),
      org,
      connected,
      revisionFor(connected, {
        bookingId: first.booking_id,
        status,
        rooms: changed.map((room, index) => ({
          ...room,
          roomId: room.roomId ?? first.rooms[index]?.booking_room_id,
        })),
        fee,
        minutesLater,
      }),
    );

  return { client, first, revise, booking: () => bookingOf(client, connected, first) };
};

/** The cancellation fee on each reservation's folio. */
const feesOf = (client: Client, ids: string[]) =>
  Promise.all(
    ids.map(async (id) => {
      const reservation = await client.reservation.get({ id });
      const folio = await client.folio.get({ id: reservation.folio.id });

      return folio.items
        .filter((item) => item.kind === 'fee' && !item.voidedAt)
        .reduce((sum, item) => sum + item.amount, 0);
    }),
  );

describe('an OTA cancellation fee split over rooms', () => {
  it('puts what does not divide evenly on the last room', async () => {
    const rooms = [
      { from: 10, to: 12 },
      { from: 10, to: 12 },
      { from: 10, to: 12 },
    ];

    const { client, revise, booking } = await booked(rooms);

    await revise('cancelled', rooms, { fee: 100_001 });

    const { reservations } = await booking();

    expect(
      await feesOf(
        client,
        reservations.map(({ id }) => id),
      ),
    ).toEqual([33_333, 33_333, 33_335]);
  });

  it('splits evenly over rooms the OTA sold for nothing', async () => {
    const rooms = [
      { from: 10, to: 12, nightly: 0 },
      { from: 10, to: 12, nightly: 0 },
    ];

    const { client, revise, booking } = await booked(rooms);

    await revise('cancelled', rooms, { fee: 60_000 });

    const { reservations } = await booking();

    expect(
      await feesOf(
        client,
        reservations.map(({ id }) => id),
      ),
    ).toEqual([30_000, 30_000]);
  });

  it('leaves out a room the hotel already cancelled', async () => {
    const rooms = [
      { from: 10, to: 12 },
      { from: 10, to: 12 },
      { from: 10, to: 12 },
    ];

    const { client, revise, booking } = await booked(rooms);
    const before = await booking();
    const [kept, gone, last] = before.reservations.map(({ id }) => id);

    await client.reservation.cancel({ id: gone ?? '', reason: 'Guest called', waiveFee: true });
    await revise('cancelled', rooms, { fee: 90_000 });

    const after = await booking();

    expect(after).toMatchObject({ state: 'applied', status: 'cancelled' });
    expect(await feesOf(client, [kept ?? '', gone ?? '', last ?? ''])).toEqual([45_000, 0, 45_000]);
  });
});

describe('an OTA change that leaves out a room the hotel already cancelled', () => {
  it('applies, and leaves that room as it was', async () => {
    const rooms = [
      { from: 10, to: 12 },
      { from: 10, to: 12 },
    ];

    const { client, first, revise, booking } = await booked(rooms);
    const [kept, gone] = (await booking()).reservations.map(({ id }) => id);

    await client.reservation.cancel({ id: gone ?? '', reason: 'Guest called', waiveFee: true });
    await revise('modified', [{ from: 10, to: 13, roomId: first.rooms[0]?.booking_room_id }]);

    await expect(booking()).resolves.toMatchObject({ state: 'applied' });
    await expect(client.reservation.get({ id: gone ?? '' })).resolves.toMatchObject({
      status: 'cancelled',
      cancelReason: 'Guest called',
    });
    await expect(client.reservation.get({ id: kept ?? '' })).resolves.toMatchObject({
      status: 'confirmed',
    });
  });

  it('cancels a room the OTA drops with the reason it came from', async () => {
    const rooms = [
      { from: 10, to: 12 },
      { from: 10, to: 12 },
    ];

    const { client, first, revise, booking } = await booked(rooms);
    const [, dropped] = (await booking()).reservations.map(({ id }) => id);

    await revise('modified', [{ from: 10, to: 12, roomId: first.rooms[0]?.booking_room_id }]);

    await expect(client.reservation.get({ id: dropped ?? '' })).resolves.toMatchObject({
      status: 'cancelled',
      cancelReason: 'Cancelled on Booking.com',
    });
  });
});
