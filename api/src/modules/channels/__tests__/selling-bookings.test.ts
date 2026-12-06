import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { bookingOf, connectedHotel, deliverRevision, revisionFor } from '#/test/channels.ts';
import { setPlanAccess } from '#/test/fake-core.ts';
import { fakeChannex } from '#/test/fake-channex.ts';
import { clientAs, daysFromNow, newOrg } from '#/test/helpers.ts';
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

type SetUp = Awaited<ReturnType<typeof setUp>>;

const madeBy = async ({ client, connected }: SetUp, revision: ReturnType<typeof revisionFor>) => {
  const booking = await bookingOf(client, connected, revision);

  return Promise.all(booking.reservations.map(({ id }) => client.reservation.get({ id })));
};

describe('a booking PMS may not apply', () => {
  it('waits when the plugin left the organisation’s plan', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const connected = await connectedHotel(client, org);
    const revision = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

    setPlanAccess(org, 'read_only');
    await deliverRevision(address(), org, connected, revision);

    await expect(bookingOf(client, connected, revision)).resolves.toMatchObject({
      state: 'needs_attention',
      issue: { code: 'READ_ONLY' },
      reservations: [],
    });
  });

  it('waits when it is in another currency than the property’s', async () => {
    const { org, client, connected } = await setUp();

    const revision = {
      ...revisionFor(connected, { rooms: [{ from: 10, to: 12 }] }),
      currency: 'USD',
    };

    await deliverRevision(address(), org, connected, revision);

    await expect(bookingOf(client, connected, revision)).resolves.toMatchObject({
      state: 'needs_attention',
      issue: { code: 'CURRENCY_MISMATCH', data: { currency: 'USD' } },
      reservations: [],
    });
  });
});

describe('the rooms of a booking', () => {
  it('makes a single room no group', async () => {
    const ready = await setUp();
    const revision = revisionFor(ready.connected, { rooms: [{ from: 10, to: 12 }] });

    await deliverRevision(address(), ready.org, ready.connected, revision);

    expect(await madeBy(ready, revision)).toEqual([
      expect.objectContaining({ groupId: null, status: 'confirmed' }),
    ]);
  });

  it('groups a single room once a change adds a second one', async () => {
    const ready = await setUp();
    const first = revisionFor(ready.connected, { rooms: [{ from: 10, to: 12 }] });

    await deliverRevision(address(), ready.org, ready.connected, first);

    const changed = revisionFor(ready.connected, {
      bookingId: first.booking_id,
      status: 'modified',
      rooms: [
        { from: 10, to: 12 },
        { from: 12, to: 13 },
      ],
      minutesLater: 1,
    });

    await deliverRevision(address(), ready.org, ready.connected, changed);

    const made = await madeBy(ready, first);

    expect(made).toHaveLength(2);
    expect(made.map(({ groupName }) => groupName)).toEqual([
      `Booking.com ${first.ota_reservation_code}`,
      `Booking.com ${first.ota_reservation_code}`,
    ]);
    expect(new Set(made.map(({ groupId }) => groupId)).size).toBe(1);
  });

  it('changes only the room a change names', async () => {
    const ready = await setUp();

    const first = revisionFor(ready.connected, {
      rooms: [
        { from: 10, to: 12 },
        { from: 20, to: 22 },
      ],
    });

    await deliverRevision(address(), ready.org, ready.connected, first);

    const changed = revisionFor(ready.connected, {
      bookingId: first.booking_id,
      status: 'modified',
      rooms: [
        { from: 10, to: 12 },
        { from: 21, to: 23 },
      ],
      minutesLater: 1,
    });

    await deliverRevision(address(), ready.org, ready.connected, changed);

    expect(
      (await madeBy(ready, first)).map(({ checkIn, checkOut }) => ({ checkIn, checkOut })),
    ).toEqual([
      { checkIn: daysFromNow(10), checkOut: daysFromNow(12) },
      { checkIn: daysFromNow(21), checkOut: daysFromNow(23) },
    ]);
  });

  it('cancels a room the OTA marks cancelled and books none for a new cancelled one', async () => {
    const ready = await setUp();

    const first = revisionFor(ready.connected, {
      rooms: [
        { from: 10, to: 12 },
        { from: 12, to: 13 },
        { from: 14, to: 15, cancelled: true },
      ],
    });

    await deliverRevision(address(), ready.org, ready.connected, first);

    expect(await madeBy(ready, first)).toHaveLength(2);

    const changed = revisionFor(ready.connected, {
      bookingId: first.booking_id,
      status: 'modified',
      rooms: [
        { from: 10, to: 12 },
        { from: 12, to: 13, cancelled: true },
        { from: 14, to: 15, cancelled: true },
      ],
      minutesLater: 1,
    });

    await deliverRevision(address(), ready.org, ready.connected, changed);

    expect(
      (await madeBy(ready, first)).map(({ checkIn, status }) => ({ checkIn, status })),
    ).toEqual([
      { checkIn: daysFromNow(10), status: 'confirmed' },
      { checkIn: daysFromNow(12), status: 'cancelled' },
    ]);
  });

  it('keeps every room when a change lists none', async () => {
    const ready = await setUp();
    const first = revisionFor(ready.connected, { rooms: [{ from: 10, to: 12 }] });

    await deliverRevision(address(), ready.org, ready.connected, first);

    const changed = revisionFor(ready.connected, {
      bookingId: first.booking_id,
      status: 'modified',
      rooms: [],
      minutesLater: 1,
    });

    await deliverRevision(address(), ready.org, ready.connected, changed);

    expect((await madeBy(ready, first)).map(({ status }) => status)).toEqual(['confirmed']);
  });
});

describe('the booker of a booking cancelled before PMS saw it', () => {
  it('is kept as a guest', async () => {
    const { org, client, connected } = await setUp();
    const revision = revisionFor(connected, { rooms: [{ from: 10, to: 12 }], status: 'cancelled' });

    await deliverRevision(address(), org, connected, revision);

    const { items } = await client.guest.list({});

    expect(items).toEqual([expect.objectContaining({ name: 'Anna Smith' })]);
  });
});
