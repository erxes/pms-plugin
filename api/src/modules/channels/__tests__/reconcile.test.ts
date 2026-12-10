import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { CHANNEL_RECONCILE_JOB } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { channelBookings } from '#/db/schema/channelBookings.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { availabilityOn, connectedHotel, revisionFor } from '#/test/channels.ts';
import {
  channexAccount,
  channexChannel,
  channexOf,
  channexProperty,
  channexRevision,
  failChannex,
  fakeChannex,
} from '#/test/fake-channex.ts';
import { clientAs, daysFromNow, eventsOf, newOrg, stayOf } from '#/test/helpers.ts';
import { JOB_TOKEN, runJob, runQueuedJobs, serveApi } from '#/test/jobs.ts';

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

afterEach(() => {
  vi.useRealTimers();
});

const MINUTE_MS = 60_000;
const DAY_MINUTES = 24 * 60;

/** Moves the clock `minutes` ahead of now. */
const later = (minutes: number) => {
  const now = Date.now();

  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(now + minutes * MINUTE_MS);
};

const reconcile = async (org: string) => {
  expect(await runJob(org, CHANNEL_RECONCILE_JOB)).toBe(204);
};

describe('a connection whose pushes keep failing', () => {
  it('turns failing after 30 minutes, tells the staff once and recovers on a good push', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const connected = await connectedHotel(client, org);
    const { place, key, connection } = connected;

    // Read before the clock moves: 31 minutes later can be tomorrow.
    const nights = [10, 11, 12].map((day) => daysFromNow(day));

    failChannex(key, 'POST /availability', 503);
    await client.reservation.create({ ...stayOf(place, 10, 12), confirm: true });
    await runQueuedJobs(org);

    const erring = await client.channel.get({ id: connection.id });

    expect(erring.status).toBe('active');
    expect(erring.errorSince).toBeInstanceOf(Date);

    const failingEvents = async () =>
      (await eventsOf(org)).filter(({ type }) => type === 'pms.channel.failing');

    later(29);
    await reconcile(org);
    await expect(client.channel.get({ id: connection.id })).resolves.toMatchObject({
      status: 'active',
    });

    later(2);
    await reconcile(org);
    await reconcile(org);
    await expect(client.channel.get({ id: connection.id })).resolves.toMatchObject({
      status: 'failing',
    });

    const told = await failingEvents();

    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({
      payload: {
        connectionId: connection.id,
        propertyId: place.property.id,
        error: erring.lastError,
      },
      summary: `${place.property.name}: the channel manager has failed for 30 minutes`,
    });

    await runQueuedJobs(org);

    await expect(client.channel.get({ id: connection.id })).resolves.toMatchObject({
      status: 'active',
      errorSince: null,
      lastError: null,
    });
    expect(nights.map((night) => availabilityOn(connected, night))).toEqual([1, 1, 2]);
  });
});

describe('the bookings the webhooks missed', () => {
  it('are pulled once per account and taken by the connection selling their property', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const key = channexAccount();
    const first = await connectedHotel(client, org, { key });
    const second = await connectedHotel(client, org, { key });
    const elsewhere = channexProperty(key, 'Elsewhere');

    const missed = [
      revisionFor(first, { rooms: [{ from: 10, to: 12 }] }),
      revisionFor(second, { rooms: [{ from: 20, to: 21 }] }),
    ];

    const foreign = revisionFor(
      {
        ...first,
        connection: { ...first.connection, externalId: elsewhere.propertyId },
        roomTypeId: elsewhere.roomTypeId,
        ratePlanId: elsewhere.ratePlanId,
      },
      { rooms: [{ from: 10, to: 12 }] },
    );

    [...missed, foreign].forEach((revision) => channexRevision(key, revision));
    await reconcile(org);

    const reservedIn = async (connectionId: string) => {
      const { items } = await client.channelBooking.list({ connectionId });

      return Promise.all(
        items.map(async ({ id }) => {
          const booking = await client.channelBooking.get({ id });

          const reservation = await client.reservation.get({
            id: booking.reservations[0]?.id ?? '',
          });

          return [booking.revisionId, reservation.propertyId];
        }),
      );
    };

    await expect(reservedIn(first.connection.id)).resolves.toEqual([
      [missed[0]?.id, first.place.property.id],
    ]);
    await expect(reservedIn(second.connection.id)).resolves.toEqual([
      [missed[1]?.id, second.place.property.id],
    ]);
    expect(channexOf(key).acked.toSorted()).toEqual(missed.map(({ id }) => id).toSorted());
    expect(channexOf(key).feed).toEqual([foreign.id]);
    expect((await client.channel.get({ id: first.connection.id })).pulledAt).toBeInstanceOf(Date);
  });

  it('do not stop the pull when the channel manager refuses the feed', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { connection, key } = await connectedHotel(client, org);

    failChannex(key, 'GET /booking_revisions/feed', 500);
    await reconcile(org);

    const { items } = await client.channel.messages({ id: connection.id, kind: 'bookings' });

    expect(items[0]).toMatchObject({
      direction: 'in',
      result: 'retry',
      httpStatus: 500,
      summary: 'Missed bookings were not pulled',
    });
    await expect(client.channel.get({ id: connection.id })).resolves.toMatchObject({
      pulledAt: null,
    });
  });
});

describe('a hold that lapses', () => {
  it('gives its room back to the OTAs on the next reconcile', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const connected = await connectedHotel(client, org);
    const hold = await client.reservation.create(stayOf(connected.place, 10, 12));

    await runQueuedJobs(org);
    expect([10, 11].map((day) => availabilityOn(connected, daysFromNow(day)))).toEqual([1, 1]);

    await withOrg(org, (tx) =>
      tx
        .update(reservations)
        .set({ heldUntil: new Date(Date.now() - MINUTE_MS) })
        .where(eq(reservations.id, hold.id)),
    );

    const pushes = channexOf(connected.key).availability.length;

    await reconcile(org);
    await runQueuedJobs(org);

    expect(channexOf(connected.key).availability.slice(pushes)).toEqual([
      [
        {
          property_id: connected.connection.externalId,
          room_type_id: connected.roomTypeId,
          date_from: daysFromNow(10),
          date_to: daysFromNow(11),
          availability: 2,
        },
      ],
    ]);
  });
});

describe('old channel records', () => {
  it('lose their payloads after 30 days and leave the log after 90', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const connected = await connectedHotel(client, org);
    const { id } = connected.connection;

    channexRevision(connected.key, revisionFor(connected, { rooms: [{ from: 10, to: 12 }] }));
    await reconcile(org);

    const first = (await client.channel.messages({ id })).items;
    const ids = new Set(first.map((message) => message.id));

    const logged = async () =>
      (await client.channel.messages({ id })).items.filter((message) => ids.has(message.id));

    const raws = () =>
      withOrg(org, (tx) => tx.select({ raw: channelBookings.raw }).from(channelBookings));

    expect(first.filter(({ payload }) => payload !== null).length).toBeGreaterThan(0);
    expect((await raws()).map(({ raw }) => raw !== null)).toEqual([true]);

    later(29 * DAY_MINUTES);
    await reconcile(org);
    expect(await logged()).toEqual(first);

    later(2 * DAY_MINUTES);
    await reconcile(org);
    expect(await logged()).toEqual(first.map((message) => ({ ...message, payload: null })));
    expect(await raws()).toEqual([{ raw: null }]);

    later(60 * DAY_MINUTES);
    await reconcile(org);
    expect(await logged()).toEqual([]);
  });
});

describe('the OTAs a property is sold on', () => {
  it('fetches each list on connect, then only when staff refresh that connection', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const key = channexAccount();
    const first = await connectedHotel(client, org, { key });
    const second = await connectedHotel(client, org, { key });
    const { requests } = channexOf(key);
    const listCalls = () => requests.filter((route) => route === 'GET /channels').length;

    expect(listCalls()).toBe(2);
    channexChannel(key, first.connection.externalId, 'Airbnb', true);
    channexChannel(key, second.connection.externalId, 'CTrip', true);

    const before = requests.length;

    await reconcile(org);
    await reconcile(org);

    const periodic = requests.slice(before);

    expect(periodic).not.toContain('GET /channels');
    expect(periodic.filter((route) => route === 'GET /booking_revisions/feed')).toHaveLength(2);
    await client.channel.refreshChannels({ id: first.connection.id });
    await expect(client.channel.get({ id: first.connection.id })).resolves.toMatchObject({
      channels: ['Airbnb'],
    });
    await expect(
      client.channel.list({ propertyId: second.place.property.id }),
    ).resolves.toMatchObject([{ id: second.connection.id, channels: [] }]);
    expect(listCalls()).toBe(3);
  });

  it('preserves the last list on a failed manual refresh and allows a retry', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { key, connection } = await connectedHotel(client, org);
    const input = { id: connection.id };
    const listed = async () => (await client.channel.get(input)).channels;

    channexChannel(key, connection.externalId, 'BookingCom', true);
    await client.channel.refreshChannels(input);
    channexChannel(key, connection.externalId, 'CTrip', true);
    failChannex(key, 'GET /channels', 422);

    await expect(client.channel.refreshChannels(input)).rejects.toMatchObject({
      code: 'CHANNEL_REFUSED',
    });
    expect(await listed()).toEqual(['BookingCom']);
    await client.channel.refreshChannels(input);
    expect(await listed()).toEqual(['BookingCom', 'CTrip']);
  });
});
