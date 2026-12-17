import { expect, it, vi } from 'vite-plus/test';
import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { connectedHotel, revisionFor } from '#/test/channels.ts';
import { channexRevision, fakeChannex } from '#/test/fake-channex.ts';
import { PERMISSIONS } from '#/core.ts';
import { NIGHT, ALL, staffIn, hotel, daysFromNow, clientAs, newOrg } from '#/test/helpers.ts';
import { JOB_TOKEN, serveApi } from '#/test/jobs.ts';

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

const setUp = async () => {
  const org = newOrg();
  const client = clientAs(org);

  return { org, client, connected: await connectedHotel(client, org) };
};

it('finds an unimported arrival and reconciles it after import', async () => {
  const org = newOrg();
  const client = clientAs(org);
  const connected = await connectedHotel(client, org);
  const revision = revisionFor(connected, { rooms: [{ from: 2, to: 4 }] });
  channexRevision(connected.key, revision);
  const input = { connectionId: connected.connection.id, from: daysFromNow(2), to: daysFromNow(2) };
  const request = { connectionId: input.connectionId, revisionId: revision.id };
  const other = await staffIn(org, (await hotel(client)).property.id);
  await expect(other.channelBooking.reconcile(input)).rejects.toMatchObject({
    code: 'PROPERTY_ACCESS',
  });
  await expect(other.channelBooking.importRevision(request)).rejects.toMatchObject({
    code: 'PROPERTY_ACCESS',
  });
  await expect(clientAs(newOrg()).channelBooking.reconcile(input)).rejects.toMatchObject({
    code: 'NOT_FOUND',
  });

  const viewer = clientAs(
    org,
    ALL.filter((p) => p !== PERMISSIONS.channelManage),
  );

  await expect(viewer.channelBooking.importRevision(request)).rejects.toMatchObject({
    code: 'NOT_ALLOWED',
  });
  await expect(client.channelBooking.reconcile(input)).resolves.toMatchObject({
    checked: 1,
    differences: [{ kind: 'missing_in_pms', revisionId: revision.id }],
  });
  await client.channelBooking.importRevision(request);
  await expect(client.channelBooking.reconcile(input)).resolves.toMatchObject({
    checked: 1,
    differences: [],
  });
});

it('looks up arrivals moved outside the search window and compares currencies', async () => {
  const { client, connected } = await setUp();
  const base = revisionFor(connected, { rooms: [{ from: 2, to: 4 }] });
  channexRevision(connected.key, base);
  const connectionId = connected.connection.id;
  await client.channelBooking.importRevision({ connectionId, revisionId: base.id });

  const moved = revisionFor(connected, {
    bookingId: base.booking_id,
    status: 'modified',
    minutesLater: 1,
    rooms: [{ from: 5, to: 7, roomId: base.rooms[0]?.booking_room_id }],
  });

  channexRevision(connected.key, { ...moved, currency: 'USD' });

  const result = await client.channelBooking.reconcile({
    connectionId,
    from: daysFromNow(2),
    to: daysFromNow(2),
  });

  expect(result.differences.map((d) => d.kind)).toEqual(['dates', 'amount']);
});

it('limits comparisons to 31 arrival dates inclusive', async () => {
  const { client, connected } = await setUp();
  const range = { connectionId: connected.connection.id, from: daysFromNow(1) };
  await expect(
    client.channelBooking.reconcile({ ...range, to: daysFromNow(31) }),
  ).resolves.toMatchObject({ checked: 0 });
  await expect(
    client.channelBooking.reconcile({ ...range, to: daysFromNow(32) }),
  ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
});

const importedArrival = async () => {
  const { client, connected } = await setUp();
  const rooms = [{ from: 2, to: 4 }];
  const first = revisionFor(connected, { rooms });
  channexRevision(connected.key, first);
  const connectionId = connected.connection.id;
  const stored = await client.channelBooking.importRevision({ connectionId, revisionId: first.id });

  const compare = () =>
    client.channelBooking.reconcile({ connectionId, from: daysFromNow(2), to: daysFromNow(3) });

  return { client, connected, first, stored, compare, bookingId: first.booking_id };
};

it.each(['booking', 'room'])(
  'identifies a cancelled channel %s and the affected reservation',
  async (scope) => {
    const { connected, stored, compare, bookingId } = await importedArrival();

    const next = revisionFor(connected, {
      bookingId,
      status: scope === 'booking' ? 'cancelled' : 'modified',
      rooms: [{ from: 2, to: 4, cancelled: scope === 'room' }],
    });

    channexRevision(connected.key, next);
    await expect(compare()).resolves.toMatchObject({
      checked: 1,
      differences: [
        {
          kind: 'cancelled_in_channel',
          revisionId: next.id,
          channelBookingId: stored.id,
          reservationId: stored.reservations[0]?.id,
          pms: { cancelled: false },
          channel: { cancelled: true, roomTypeId: connected.place.roomType.id },
        },
      ],
    });
  },
);

it('reports a local cancellation only while the channel still sells the booking', async () => {
  const { client, connected, stored, compare, bookingId } = await importedArrival();
  await client.reservation.cancel({
    id: stored.reservations[0]?.id ?? '',
    reason: 'Changed plans',
  });
  await expect(compare()).resolves.toMatchObject({
    differences: [
      { kind: 'cancelled_in_pms', pms: { cancelled: true }, channel: { cancelled: false } },
    ],
  });
  channexRevision(
    connected.key,
    revisionFor(connected, { bookingId, status: 'cancelled', rooms: [{ from: 2, to: 4 }] }),
  );
  await expect(compare()).resolves.toMatchObject({ checked: 1, differences: [] });
});

it.each([
  { from: 3, to: 4 },
  { from: 2, to: 5 },
])(
  'detects a single changed stay boundary $from to $to without a rate plan',
  async ({ from, to }) => {
    const { connected, compare, bookingId } = await importedArrival();

    const next = revisionFor(connected, {
      bookingId,
      status: 'modified',
      rooms: [{ from, to, ratePlanId: null }],
    });

    channexRevision(connected.key, next);
    const { differences } = await compare();
    expect(differences).toMatchObject([
      {
        kind: 'dates',
        channel: {
          checkIn: daysFromNow(from),
          checkOut: daysFromNow(to),
          roomTypeId: connected.place.roomType.id,
        },
      },
      {
        kind: 'amount',
        pms: { amount: 2 * NIGHT },
        channel: { amount: (to - from) * NIGHT, cancelled: false },
      },
    ]);
  },
);

it('reports only the local reservation when a booking now belongs to another property', async () => {
  const { connected, compare, first, stored } = await importedArrival();
  channexRevision(connected.key, { ...first, property_id: 'other-property' });
  await expect(compare()).resolves.toMatchObject({
    checked: 0,
    differences: [
      {
        kind: 'missing_in_channel',
        externalId: first.booking_id,
        revisionId: null,
        channel: null,
        channelBookingId: stored.id,
        reservationId: stored.reservations[0]?.id,
        pms: { cancelled: false },
      },
    ],
  });
});

it('links an unmapped booking to its stored record even without a reservation', async () => {
  const { client, connected } = await setUp();
  const connectionId = connected.connection.id;
  const revision = revisionFor(connected, { rooms: [{ from: 2, to: 4, ratePlanId: 'unmapped' }] });
  channexRevision(connected.key, revision);

  const stored = await client.channelBooking.importRevision({
    connectionId,
    revisionId: revision.id,
  });

  expect(stored.state).toBe('needs_attention');

  const result = await client.channelBooking.reconcile({
    connectionId,
    from: daysFromNow(2),
    to: daysFromNow(2),
  });

  expect(result.differences).toMatchObject([
    {
      kind: 'missing_in_pms',
      channelBookingId: stored.id,
      pms: null,
      reservationId: null,
      channel: { roomTypeId: null, amount: 2 * NIGHT },
    },
  ]);
});

it('identifies a newly added room without flagging the original room', async () => {
  const { connected, compare, bookingId, stored } = await importedArrival();

  const next = revisionFor(connected, {
    bookingId,
    status: 'modified',
    rooms: [
      { from: 2, to: 4 },
      { from: 3, to: 5 },
    ],
  });

  channexRevision(connected.key, next);
  await expect(compare()).resolves.toMatchObject({
    checked: 1,
    differences: [
      {
        kind: 'missing_in_pms',
        channelBookingId: stored.id,
        pms: null,
        channel: { checkIn: daysFromNow(3), checkOut: daysFromNow(5) },
      },
    ],
  });
});
