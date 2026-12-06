import { randomUUID } from 'node:crypto';
import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { bookingOf, connectedHotel, deliverRevision, revisionFor } from '#/test/channels.ts';
import { channexOf, fakeChannex } from '#/test/fake-channex.ts';
import { clientAs, daysFromNow, eventsOf, newOrg } from '#/test/helpers.ts';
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

describe('a booking the OTA changes', () => {
  it('moves its reservation to the new nights at the OTA’s new price', async () => {
    const { org, client, connected } = await setUp();
    const first = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

    await deliverRevision(address(), org, connected, first);

    const before = await bookingOf(client, connected, first);

    const changed = revisionFor(connected, {
      bookingId: first.booking_id,
      status: 'modified',
      rooms: [{ from: 11, to: 14, nightly: 120_000 }],
      minutesLater: 1,
    });

    await deliverRevision(address(), org, connected, changed);

    const after = await bookingOf(client, connected, first);

    expect(after).toMatchObject({ revisionId: changed.id, status: 'modified', state: 'applied' });
    expect(after.reservations).toEqual([
      expect.objectContaining({
        id: before.reservations[0]?.id,
        status: 'confirmed',
        checkIn: daysFromNow(11),
        checkOut: daysFromNow(14),
        totalAmount: 360_000,
      }),
    ]);
    expect(channexOf(connected.key).acked).toEqual([first.id, changed.id]);
  });

  it('keeps one reservation when the change renames the OTA room', async () => {
    const { org, client, connected } = await setUp();
    const first = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

    await deliverRevision(address(), org, connected, first);

    const before = await bookingOf(client, connected, first);
    const roomId = randomUUID();

    const change = (from: number, to: number, minutesLater: number) =>
      revisionFor(connected, {
        bookingId: first.booking_id,
        status: 'modified',
        rooms: [{ from, to, roomId }],
        minutesLater,
      });

    await deliverRevision(address(), org, connected, change(10, 13, 1));
    await deliverRevision(address(), org, connected, change(11, 13, 2));

    const after = await bookingOf(client, connected, first);

    expect(after.reservations).toEqual([
      expect.objectContaining({
        id: before.reservations[0]?.id,
        number: before.reservations[0]?.number,
        status: 'confirmed',
        checkIn: daysFromNow(11),
        checkOut: daysFromNow(13),
      }),
    ]);
  });

  it('applies a change that comes before its booking and ignores the booking after it', async () => {
    const { org, client, connected } = await setUp();
    const bookingId = randomUUID();
    const original = revisionFor(connected, { bookingId, rooms: [{ from: 10, to: 12 }] });

    const changed = revisionFor(connected, {
      bookingId,
      status: 'modified',
      rooms: [{ from: 10, to: 13 }],
      minutesLater: 1,
    });

    await deliverRevision(address(), org, connected, changed);
    await deliverRevision(address(), org, connected, original);

    const booking = await bookingOf(client, connected, original);

    expect(booking).toMatchObject({ revisionId: changed.id, status: 'modified', state: 'applied' });
    expect(booking.reservations).toEqual([
      expect.objectContaining({
        checkIn: daysFromNow(10),
        checkOut: daysFromNow(13),
        totalAmount: 300_000,
      }),
    ]);
    expect(channexOf(connected.key).acked).toEqual([changed.id, original.id]);
  });
});

describe('a booking of several rooms', () => {
  it('makes one reservation per room in one group, at the OTA’s total', async () => {
    const { org, client, connected } = await setUp();

    const revision = revisionFor(connected, {
      rooms: [
        { from: 10, to: 12 },
        { from: 10, to: 12, nightly: 90_000 },
        { from: 12, to: 13 },
      ],
    });

    await deliverRevision(address(), org, connected, revision);

    const booking = await bookingOf(client, connected, revision);

    const made = await Promise.all(
      booking.reservations.map(({ id }) => client.reservation.get({ id })),
    );

    expect(made).toHaveLength(3);
    expect(new Set(made.map(({ groupId }) => groupId)).size).toBe(1);
    expect(made[0]?.groupId).toEqual(expect.any(String));
    expect(made.map(({ groupName }) => groupName)).toEqual(
      Array.from({ length: 3 }, () => `Booking.com ${revision.ota_reservation_code}`),
    );
    expect(made.reduce((sum, { totalAmount }) => sum + totalAmount, 0)).toBe(480_000);
    expect(revision.amount).toBe('4800.00');
  });

  it('cancels the room a change leaves out, and only that one', async () => {
    const { org, client, connected } = await setUp();

    const rooms = [
      { from: 10, to: 12 },
      { from: 12, to: 13 },
    ];

    const revision = revisionFor(connected, { rooms });

    await deliverRevision(address(), org, connected, revision);

    const changed = revisionFor(connected, {
      bookingId: revision.booking_id,
      status: 'modified',
      rooms: rooms.slice(0, 1),
      minutesLater: 1,
    });

    await deliverRevision(address(), org, connected, changed);

    const { reservations } = await bookingOf(client, connected, revision);

    expect(reservations.map(({ checkIn, status }) => ({ checkIn, status }))).toEqual([
      { checkIn: daysFromNow(10), status: 'confirmed' },
      { checkIn: daysFromNow(12), status: 'cancelled' },
    ]);
  });
});

describe('a booking PMS cannot apply', () => {
  it('waits with its issue until a member maps the rate, then retry books it', async () => {
    const { org, client, connected } = await setUp();
    const { place } = connected;

    const revision = revisionFor(connected, {
      rooms: [{ from: 10, to: 12, ratePlanId: 'channex-rate-nr' }],
    });

    await deliverRevision(address(), org, connected, revision);

    const waiting = await bookingOf(client, connected, revision);
    const issue = { code: 'NOT_MAPPED', message: "The OTA's rate channex-rate-nr is not mapped" };

    expect(waiting).toMatchObject({ state: 'needs_attention', issue, reservations: [] });
    expect(channexOf(connected.key).acked).toEqual([revision.id]);
    await expect(
      client.channelBooking.list({
        connectionId: connected.connection.id,
        state: 'needs_attention',
      }),
    ).resolves.toMatchObject({
      items: [{ id: waiting.id }],
    });
    await expect(client.channelBooking.retry({ id: waiting.id })).resolves.toMatchObject({
      state: 'needs_attention',
      issue,
    });
    expect(
      (await eventsOf(org)).filter(({ type }) => type === 'pms.channel_booking.needs_attention'),
    ).toHaveLength(1);

    const plan = await client.ratePlan.create({
      propertyId: place.property.id,
      code: 'NR',
      name: 'Non-refundable',
    });

    await client.rate.create({
      ratePlanId: plan.id,
      roomTypeId: place.roomType.id,
      amount: 90_000,
    });
    await client.ratePlan.setStatus({ id: plan.id, status: 'active' });
    await client.channel.map({
      id: connected.connection.id,
      roomMaps: [{ roomTypeId: place.roomType.id, externalId: connected.roomTypeId }],
      rateMaps: [
        {
          roomTypeId: place.roomType.id,
          ratePlanId: place.plan.id,
          externalId: connected.ratePlanId,
        },
        { roomTypeId: place.roomType.id, ratePlanId: plan.id, externalId: 'channex-rate-nr' },
      ],
    });

    const applied = await client.channelBooking.retry({ id: waiting.id });

    expect(applied).toMatchObject({
      state: 'applied',
      issue: null,
      reservations: [expect.objectContaining({ status: 'confirmed', totalAmount: 200_000 })],
    });
    await expect(
      client.reservation.get({ id: applied.reservations[0]?.id ?? '' }),
    ).resolves.toMatchObject({ ratePlanId: plan.id });
    await expect(client.channelBooking.retry({ id: waiting.id })).rejects.toMatchObject({
      code: 'WRONG_STATUS',
      data: { status: 'applied' },
    });
  });
});

describe('a room the OTA sends without a rate', () => {
  it('waits until its room type is mapped, then books it at that room’s rate', async () => {
    const { org, client, connected } = await setUp();
    const { place } = connected;
    const propertyId = place.property.id;

    const revision = revisionFor(connected, {
      rooms: [{ from: 10, to: 12, roomTypeId: 'channex-room-suite', ratePlanId: null }],
    });

    await deliverRevision(address(), org, connected, revision);

    const waiting = await bookingOf(client, connected, revision);

    expect(waiting).toMatchObject({
      state: 'needs_attention',
      issue: { code: 'NOT_MAPPED', message: "The OTA's room channex-room-suite is not mapped" },
    });

    const suite = await client.roomType.create({ propertyId, code: 'STE', name: 'Suite' });

    await client.room.create({ propertyId, roomTypeId: suite.id, number: '201' });
    await client.channel.map({
      id: connected.connection.id,
      roomMaps: [
        { roomTypeId: place.roomType.id, externalId: connected.roomTypeId },
        { roomTypeId: suite.id, externalId: 'channex-room-suite' },
      ],
      rateMaps: [
        {
          roomTypeId: place.roomType.id,
          ratePlanId: place.plan.id,
          externalId: connected.ratePlanId,
        },
        { roomTypeId: suite.id, ratePlanId: place.plan.id, externalId: 'channex-rate-suite' },
      ],
    });

    const applied = await client.channelBooking.retry({ id: waiting.id });

    expect(applied).toMatchObject({
      state: 'applied',
      issue: null,
      reservations: [
        expect.objectContaining({
          roomTypeId: suite.id,
          status: 'confirmed',
          totalAmount: 200_000,
        }),
      ],
    });
    await expect(
      client.reservation.get({ id: applied.reservations[0]?.id ?? '' }),
    ).resolves.toMatchObject({ ratePlanId: place.plan.id });
  });

  it('books a room sent without a rate at its room type’s base plan, not an older derived one', async () => {
    const { org, client, connected } = await setUp();
    const { place } = connected;
    const propertyId = place.property.id;

    const members = await client.ratePlan.create({
      propertyId,
      code: 'MEM',
      name: 'Members',
      parentId: place.plan.id,
      adjustPercent: -10,
    });

    const rack = await client.ratePlan.create({ propertyId, code: 'RACK', name: 'Rack' });

    await client.rate.create({ ratePlanId: rack.id, roomTypeId: place.roomType.id, amount: 1 });
    await client.channel.map({
      id: connected.connection.id,
      roomMaps: [{ roomTypeId: place.roomType.id, externalId: connected.roomTypeId }],
      rateMaps: [
        { roomTypeId: place.roomType.id, ratePlanId: members.id, externalId: 'channex-rate-mem' },
        { roomTypeId: place.roomType.id, ratePlanId: rack.id, externalId: 'channex-rate-rack' },
      ],
    });

    const revision = revisionFor(connected, { rooms: [{ from: 10, to: 12, ratePlanId: null }] });

    await deliverRevision(address(), org, connected, revision);

    const booking = await bookingOf(client, connected, revision);

    expect(booking.state).toBe('applied');
    await expect(
      client.reservation.get({ id: booking.reservations[0]?.id ?? '' }),
    ).resolves.toMatchObject({ ratePlanId: rack.id });
  });
});
