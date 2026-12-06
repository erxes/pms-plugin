import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { bookingOf, connectedHotel, deliverRevision, revisionFor } from '#/test/channels.ts';
import { fakeChannex } from '#/test/fake-channex.ts';
import { clientAs, daysFromNow, eventsOf, newOrg, stayOf } from '#/test/helpers.ts';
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

/** A hotel with an OTA booking for nights 10–11 placed in its first room. */
const booked = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const connected = await connectedHotel(client, org);
  const first = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

  await deliverRevision(address(), org, connected, first);

  const [made] = (await bookingOf(client, connected, first)).reservations;
  const roomId = connected.place.rooms[0]?.id ?? '';

  await client.reservation.assignRoom({ id: made?.id ?? '', roomId });

  /** Delivers a later revision of the booking with `rooms`; the reservation it leaves. */
  const revise = async (rooms: Parameters<typeof revisionFor>[1]['rooms'], minutesLater = 1) => {
    const revision = revisionFor(connected, {
      bookingId: first.booking_id,
      status: 'modified',
      rooms: rooms.map((room, index) => ({ ...room, roomId: first.rooms[index]?.booking_room_id })),
      minutesLater,
    });

    await deliverRevision(address(), org, connected, revision);

    return client.reservation.get({ id: made?.id ?? '' });
  };

  /** What the OTA's revisions changed, after the room was assigned. */
  const changes = async () =>
    (await eventsOf(org))
      .filter((event) => event.type === 'pms.reservation.updated')
      .map((event) => event.payload.change)
      .slice(1);

  return { org, client, connected, first, roomId, id: made?.id ?? '', revise, changes };
};

describe('an OTA change to a reservation in a room', () => {
  it('keeps the room when it is still free for the new dates', async () => {
    const { roomId, revise, changes } = await booked();

    await expect(revise([{ from: 11, to: 13 }])).resolves.toMatchObject({
      roomId,
      checkIn: daysFromNow(11),
      checkOut: daysFromNow(13),
    });
    expect(await changes()).toEqual(['stay changed']);
  });

  it('lets the room go when another guest has it on a new night', async () => {
    const { client, connected, roomId, revise } = await booked();

    await client.reservation.create({ ...stayOf(connected.place, 12, 14), roomId, confirm: true });

    await expect(revise([{ from: 10, to: 14 }])).resolves.toMatchObject({
      roomId: null,
      checkOut: daysFromNow(14),
    });
  });

  it('lets the room go when it is out of order on a new night', async () => {
    const { client, roomId, revise } = await booked();

    await client.room.block({
      roomId,
      fromDate: daysFromNow(12),
      toDate: daysFromNow(13),
      reason: 'Broken shower',
    });

    await expect(revise([{ from: 10, to: 14 }])).resolves.toMatchObject({
      roomId: null,
      checkOut: daysFromNow(14),
    });
  });

  it('changes only the price when the OTA changes only the price', async () => {
    const { roomId, revise, changes } = await booked();

    await expect(revise([{ from: 10, to: 12, nightly: 120_000 }])).resolves.toMatchObject({
      roomId,
      checkIn: daysFromNow(10),
      totalAmount: 240_000,
    });
    expect(await changes()).toEqual(['details changed']);
  });

  it('leaves the reservation alone when the revision changes nothing', async () => {
    const { client, connected, first, roomId, revise, changes } = await booked();

    await expect(revise([{ from: 10, to: 12 }])).resolves.toMatchObject({
      roomId,
      totalAmount: 200_000,
    });
    expect(await changes()).toEqual([]);
    await expect(bookingOf(client, connected, first)).resolves.toMatchObject({ state: 'applied' });
  });

  it('needs attention when the hotel already cancelled the reservation', async () => {
    const { client, connected, first, id, revise } = await booked();

    await client.reservation.cancel({ id, reason: 'Guest called', waiveFee: true });
    await revise([{ from: 11, to: 13 }]);

    await expect(bookingOf(client, connected, first)).resolves.toMatchObject({
      state: 'needs_attention',
      issue: { code: 'WRONG_STATUS' },
    });
  });
});
