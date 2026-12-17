import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { channelAccounts } from '#/db/schema/channels.ts';
import {
  bookingOf,
  connectedHotel,
  deliverRevision,
  postWebhook,
  revisionFor,
  webhookOf,
} from '#/test/channels.ts';
import { channexOf, channexRevision, failChannex, fakeChannex } from '#/test/fake-channex.ts';
import { fakeVault } from '#/test/fake-vault.ts';
import { PERMISSIONS } from '#/core.ts';
import { ALL, staffIn, hotel, daysFromNow, clientAs, eventsOf, newOrg } from '#/test/helpers.ts';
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

const jobBase = serveApi();

const address = servedApp();

const setUp = async () => {
  const org = newOrg();
  const client = clientAs(org);

  return { org, client, connected: await connectedHotel(client, org) };
};

/** Tells PMS about `revisionId` without running the job it queues. */
const announce = (connected: Awaited<ReturnType<typeof connectedHotel>>, revisionId: string) => {
  const { path, secret } = webhookOf(connected);

  return postWebhook(address(), path, secret, {
    event: 'booking',
    property_id: connected.connection.externalId,
    payload: { revision_id: revisionId },
  });
};

describe('the job that takes a booking revision in', () => {
  it('drops and logs a revision Channex holds for another property', async () => {
    const { org, client, connected } = await setUp();
    const revision = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

    channexRevision(connected.key, { ...revision, property_id: 'another-property' });
    await announce(connected, revision.id);

    await expect(runQueuedJobs(org)).resolves.toEqual([{ name: 'channel_booking', status: 204 }]);
    await expect(
      client.channelBooking.list({ connectionId: connected.connection.id }),
    ).resolves.toMatchObject({ items: [] });
    expect(channexOf(connected.key).acked).toEqual([]);
    await expect(
      client.channel.messages({ id: connected.connection.id, kind: 'bookings' }),
    ).resolves.toMatchObject({
      items: [
        {
          result: 'refused',
          summary: `Revision ${revision.id} was not taken`,
          error: `Revision ${revision.id} is for another property`,
        },
      ],
    });
  });

  it('drops and logs a revision Channex does not have', async () => {
    const { org, client, connected } = await setUp();

    await announce(connected, 'rev-missing');

    await expect(runQueuedJobs(org)).resolves.toEqual([{ name: 'channel_booking', status: 204 }]);
    await expect(
      client.channel.messages({ id: connected.connection.id, kind: 'bookings' }),
    ).resolves.toMatchObject({
      items: [{ httpStatus: 404, summary: 'Revision rev-missing was not taken' }],
    });
  });

  it('runs again when Channex is down, and then takes the revision', async () => {
    const { org, client, connected } = await setUp();
    const revision = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

    channexRevision(connected.key, revision);
    failChannex(connected.key, 'GET /booking_revisions/:id', 503);
    await announce(connected, revision.id);

    const [failed] = await runQueuedJobs(org);

    expect(failed?.status).toBeGreaterThanOrEqual(500);
    await expect(
      client.channelBooking.list({ connectionId: connected.connection.id }),
    ).resolves.toMatchObject({ items: [] });
    await expect(
      client.channel.messages({ id: connected.connection.id, kind: 'bookings' }),
    ).resolves.toMatchObject({ items: [] });

    await runQueuedJobs(org, true);

    await expect(bookingOf(client, connected, revision)).resolves.toMatchObject({
      state: 'applied',
    });
  });

  it('skips the revision when the key is gone from the vault', async () => {
    const { org, client, connected } = await setUp();
    const revision = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

    const secretId = await withOrg(org, async (tx) => {
      const [row] = await tx.select({ id: channelAccounts.secretId }).from(channelAccounts);

      return row?.id ?? '';
    });

    channexRevision(connected.key, revision);
    await fakeVault(org).remove({ id: secretId });
    await announce(connected, revision.id);

    await expect(runQueuedJobs(org)).resolves.toEqual([{ name: 'channel_booking', status: 204 }]);
    await expect(
      client.channelBooking.list({ connectionId: connected.connection.id }),
    ).resolves.toMatchObject({ items: [] });
  });
});

describe('a booking revision PMS takes in', () => {
  it('logs that the booking was booked, then changed', async () => {
    const { org, client, connected } = await setUp();
    const first = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

    const changed = revisionFor(connected, {
      bookingId: first.booking_id,
      status: 'modified',
      rooms: [{ from: 10, to: 13, roomId: first.rooms[0]?.booking_room_id }],
      minutesLater: 1,
    });

    await deliverRevision(address(), org, connected, first);
    await deliverRevision(address(), org, connected, changed);

    const { items } = await client.channel.messages({
      id: connected.connection.id,
      kind: 'bookings',
    });

    expect(items.map(({ result, summary }) => ({ result, summary })).toReversed()).toEqual([
      { result: 'ok', summary: `Booking ${first.ota_reservation_code} booked` },
      { result: 'ok', summary: `Booking ${first.ota_reservation_code} modified` },
    ]);
  });

  it('logs a booking a member must fix, with what to fix', async () => {
    const { org, client, connected } = await setUp();

    const revision = revisionFor(connected, {
      rooms: [{ from: 10, to: 12, ratePlanId: 'channex-rate-nr' }],
    });

    await deliverRevision(address(), org, connected, revision);

    await expect(
      client.channel.messages({ id: connected.connection.id, kind: 'bookings' }),
    ).resolves.toMatchObject({
      items: [
        {
          result: 'warning',
          summary: `Booking ${revision.ota_reservation_code} needs attention`,
          error: "The OTA's rate channex-rate-nr is not mapped",
        },
      ],
    });

    const flagged = (await eventsOf(org)).filter(
      ({ type }) => type === 'pms.channel_booking.needs_attention',
    );

    expect(flagged).toMatchObject([
      {
        entity_type: 'pms.channel',
        entity_id: connected.connection.id,
        summary: `Booking ${revision.ota_reservation_code} from Booking.com needs attention: The OTA's rate channex-rate-nr is not mapped`,
      },
    ]);
  });
});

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

it.each(['current', 'superseded', 'missing'])(
  'handles a last delivery for a %s revision',
  async (state) => {
    const { org, client, connected } = await setUp();
    const revision = revisionFor(connected, { rooms: [{ from: 3, to: 5 }] });
    channexRevision(connected.key, revision);
    const connectionId = connected.connection.id;

    if (state !== 'missing')
      await client.channelBooking.importRevision({ connectionId, revisionId: revision.id });

    if (state === 'superseded') {
      const next = revisionFor(connected, {
        bookingId: revision.booking_id,
        status: 'modified',
        minutesLater: 1,
        rooms: [{ from: 3, to: 6, roomId: revision.rooms[0]?.booking_room_id }],
      });

      channexRevision(connected.key, next);
      await client.channelBooking.importRevision({ connectionId, revisionId: next.id });
    }

    failChannex(connected.key, 'GET /booking_revisions/:id', 503);

    const response = await fetch(jobBase() + '/jobs/channel_booking', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + JOB_TOKEN, 'content-type': 'application/json' },
      body: JSON.stringify({
        orgId: org,
        name: 'channel_booking',
        jobId: 'delivery-10',
        attempt: 10,
        payload: { connectionId, revisionId: revision.id },
      }),
    });

    expect(response.status).toBe(204);
    const log = await client.channel.messages({ id: connectionId, kind: 'bookings', failed: true });

    expect(log.items).toMatchObject(
      state === 'missing' ? [{ result: 'dead', externalId: revision.id }] : [],
    );
  },
);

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
