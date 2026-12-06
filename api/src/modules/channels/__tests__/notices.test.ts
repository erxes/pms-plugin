import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { CHANNEL_RECONCILE_JOB } from '#/core.ts';
import { bookingOf, connectedHotel, deliverRevision, revisionFor } from '#/test/channels.ts';
import { fakeChannex, revokeChannexKey } from '#/test/fake-channex.ts';
import { addMember, sentNotifications } from '#/test/fake-team.ts';
import { clientAs, daysFromNow, newOrg, stayOf } from '#/test/helpers.ts';
import { JOB_TOKEN, runJob, runQueuedJobs, serveApi } from '#/test/jobs.ts';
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

const told = (org: string, kind: string) =>
  sentNotifications(org).filter((notification) => notification.kind === kind);

/** How a notification writes a night: month/day. */
const dayOf = (days: number) =>
  new Intl.DateTimeFormat('en-US', { month: 'numeric', day: 'numeric', timeZone: 'UTC' }).format(
    new Date(`${daysFromNow(days)}T00:00:00Z`),
  );

const setUp = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const owner = `owner-${org}`;

  addMember(org, owner, 'owner');

  return { org, client, owner, ...(await connectedHotel(client, org)) };
};

describe('the managers are told', () => {
  it('once, when the channel manager refuses the key', async () => {
    const { org, client, owner, key, place, connection } = await setUp();

    revokeChannexKey(key);
    await client.reservation.create({ ...stayOf(place, 3, 4), confirm: true });
    await runQueuedJobs(org);
    await runQueuedJobs(org);

    const failing = await client.channel.get({ id: connection.id });

    expect(failing.status).toBe('failing');
    expect(told(org, 'pms.channel.failing')).toEqual([
      expect.objectContaining({
        userIds: [owner],
        title: 'Test Hotel: OTAs are not getting updates',
        body: failing.lastError,
        link: `/pms/channels/${connection.id}?property=${place.property.id}`,
      }),
    ]);

    expect(await runJob(org, CHANNEL_RECONCILE_JOB)).toBe(204);
    await runQueuedJobs(org);
    await runQueuedJobs(org);

    expect(told(org, 'pms.channel.failing')).toHaveLength(1);
  });

  it('when an OTA booking needs a member to fix it', async () => {
    const { org, client, owner, ...connected } = await setUp();

    const revision = revisionFor(connected, {
      rooms: [{ from: 10, to: 12, ratePlanId: 'channex-rate-nr' }],
    });

    expect(await deliverRevision(address(), org, connected, revision)).toBe(200);
    await runQueuedJobs(org);

    const booking = await bookingOf(client, connected, revision);

    expect(booking.state).toBe('needs_attention');
    expect(booking.issue?.message).toContain('channex-rate-nr');
    expect(told(org, 'pms.channel.needs_attention')).toEqual([
      expect.objectContaining({
        userIds: [owner],
        title: `Booking.com booking ${revision.ota_reservation_code} needs attention`,
        body: `Test Hotel · ${booking.issue?.message ?? ''}`,
        link: `/pms/channel-bookings/${booking.id}?property=${connected.place.property.id}`,
      }),
    ]);
  });

  it('when an OTA sells a room that is not free', async () => {
    const { org, client, owner, ...connected } = await setUp();
    const { place } = connected;

    await client.reservation.create({ ...stayOf(place, 10, 12), confirm: true });
    await client.reservation.create({ ...stayOf(place, 10, 12), confirm: true });

    const revision = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

    expect(await deliverRevision(address(), org, connected, revision)).toBe(200);
    await runQueuedJobs(org);

    const [taken] = (await bookingOf(client, connected, revision)).reservations;

    expect(taken?.status).toBe('confirmed');
    expect(told(org, 'pms.channel.oversold')).toEqual([
      expect.objectContaining({
        userIds: [owner],
        title: `Standard oversold by 1: ${dayOf(10)}, ${dayOf(11)}`,
        body: `Test Hotel · ${taken?.number ?? ''} · Booking.com`,
        link: `/pms/reservations/${taken?.id ?? ''}?property=${place.property.id}`,
      }),
    ]);
  });
});

describe('what waits for staff', () => {
  it('counts the OTA bookings to fix and the failing connections of the property', async () => {
    const { org, client, ...connected } = await setUp();
    const input = { propertyId: connected.place.property.id };

    await expect(client.waiting.counts(input)).resolves.toMatchObject({ channels: 0 });

    const unmapped = revisionFor(connected, {
      rooms: [{ from: 10, to: 12, ratePlanId: 'channex-rate-nr' }],
    });

    expect(await deliverRevision(address(), org, connected, unmapped)).toBe(200);
    await expect(client.waiting.counts(input)).resolves.toMatchObject({ channels: 1 });

    revokeChannexKey(connected.key);
    await client.reservation.create({ ...stayOf(connected.place, 3, 4), confirm: true });
    await runQueuedJobs(org);
    await runQueuedJobs(org);

    await expect(client.channel.get({ id: connected.connection.id })).resolves.toMatchObject({
      status: 'failing',
    });
    await expect(client.waiting.counts(input)).resolves.toMatchObject({ channels: 2 });

    const other = await connectedHotel(client, org);

    await expect(
      client.waiting.counts({ propertyId: other.place.property.id }),
    ).resolves.toMatchObject({ channels: 0 });
  });
});
