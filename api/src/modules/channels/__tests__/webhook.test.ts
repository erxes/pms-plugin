import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import {
  connectedHotel,
  deliverRevision,
  postWebhook,
  revisionFor,
  webhookOf,
} from '#/test/channels.ts';
import { channexOf, channexRevision, failChannex, fakeChannex } from '#/test/fake-channex.ts';
import { clientAs, daysFromNow, newOrg } from '#/test/helpers.ts';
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

serveApi();

const address = servedApp();

const setUp = async () => {
  const org = newOrg();
  const client = clientAs(org);

  return { org, client, connected: await connectedHotel(client, org) };
};

describe('a booking Channex sends', () => {
  it('becomes a confirmed reservation and its revision is acknowledged', async () => {
    const { org, client, connected } = await setUp();
    const revision = revisionFor(connected, { rooms: [{ from: 10, to: 12 }], commission: 30_000 });

    await expect(deliverRevision(address(), org, connected, revision)).resolves.toBe(200);

    const { items } = await client.channelBooking.list({ connectionId: connected.connection.id });

    expect(items).toEqual([
      expect.objectContaining({
        revisionId: revision.id,
        ota: 'BDC',
        otaReference: revision.ota_reservation_code,
        status: 'new',
        state: 'applied',
        issue: null,
      }),
    ]);

    const booking = await client.channelBooking.get({ id: items[0]?.id ?? '' });

    expect(booking.reservations).toEqual([
      expect.objectContaining({
        status: 'confirmed',
        roomTypeId: connected.place.roomType.id,
        checkIn: daysFromNow(10),
        checkOut: daysFromNow(12),
        totalAmount: 200_000,
        currency: 'MNT',
      }),
    ]);
    await expect(
      client.reservation.get({ id: booking.reservations[0]?.id ?? '' }),
    ).resolves.toMatchObject({
      channel: 'ota',
      externalReference: revision.ota_reservation_code,
      specialRequests: 'Arriving late',
    });
    expect(channexOf(connected.key).acked).toEqual([revision.id]);

    const { items: logged } = await client.channel.messages({ id: connected.connection.id });

    expect(logged.map(({ kind, result, summary }) => ({ kind, result, summary }))).toEqual(
      expect.arrayContaining([
        { kind: 'webhook', result: 'ok', summary: `Booking revision ${revision.id} received` },
        {
          kind: 'bookings',
          result: 'ok',
          summary: `Booking ${revision.ota_reservation_code} booked`,
        },
      ]),
    );
  });

  it('is booked and acknowledged once when Channex sends the same revision twice', async () => {
    const { org, client, connected } = await setUp();
    const revision = revisionFor(connected, { rooms: [{ from: 4, to: 5 }] });
    const { path, secret } = webhookOf(connected);

    const event = {
      event: 'booking',
      property_id: connected.connection.externalId,
      payload: { revision_id: revision.id },
    };

    channexRevision(connected.key, revision);
    await expect(postWebhook(address(), path, secret, event)).resolves.toBe(200);
    await expect(postWebhook(address(), path, secret, event)).resolves.toBe(200);
    await runQueuedJobs(org);

    const { items } = await client.channelBooking.list({ connectionId: connected.connection.id });
    const booking = await client.channelBooking.get({ id: items[0]?.id ?? '' });

    expect(items).toHaveLength(1);
    expect(booking.reservations).toHaveLength(1);
    expect(channexOf(connected.key).acked).toEqual([revision.id]);
  });

  it('acknowledges the revision when it comes again after a failed acknowledgement', async () => {
    const { org, client, connected } = await setUp();
    const revision = revisionFor(connected, { rooms: [{ from: 6, to: 7 }] });

    failChannex(connected.key, 'POST /booking_revisions/:id/ack', 500);
    await deliverRevision(address(), org, connected, revision);

    expect(channexOf(connected.key).acked).toEqual([]);

    const { items: logged } = await client.channel.messages({
      id: connected.connection.id,
      kind: 'ack',
    });

    expect(logged).toEqual([
      expect.objectContaining({
        result: 'retry',
        httpStatus: 500,
        summary: `Revision ${revision.id} was not acknowledged`,
      }),
    ]);

    await deliverRevision(address(), org, connected, revision);

    const { items } = await client.channelBooking.list({ connectionId: connected.connection.id });

    expect(channexOf(connected.key).acked).toEqual([revision.id]);
    await expect(client.channelBooking.get({ id: items[0]?.id ?? '' })).resolves.toMatchObject({
      state: 'applied',
      reservations: [expect.objectContaining({ status: 'confirmed' })],
    });
  });

  it('logs any other event without acting on it', async () => {
    const { org, client, connected } = await setUp();
    const { path, secret } = webhookOf(connected);
    const body = { event: 'message', property_id: connected.connection.externalId, payload: {} };

    await expect(postWebhook(address(), path, secret, body)).resolves.toBe(200);
    await expect(runQueuedJobs(org)).resolves.toEqual([]);

    const { items } = await client.channel.messages({ id: connected.connection.id });

    expect(items[0]).toMatchObject({
      kind: 'webhook',
      result: 'warning',
      summary: 'The channel manager sent message',
    });
  });
});

const bookingEvent = (propertyId: string) => ({
  event: 'booking',
  property_id: propertyId,
  payload: { revision_id: 'rev-1' },
});

describe('a call that is not Channex’s', () => {
  it('is answered 404, 401 or 400 and stores nothing', async () => {
    const first = await setUp();
    const second = await setUp();
    const { path, secret } = webhookOf(first.connected);

    const own = bookingEvent(first.connected.connection.externalId);

    const post = (to: string, key: string | undefined, body: unknown) =>
      postWebhook(address(), to, key, body);

    await expect(post(path.replace('/channex/', '/other/'), secret, own)).resolves.toBe(404);
    await expect(post(path.replace(/[^/]+$/, 'x'.repeat(101)), secret, own)).resolves.toBe(404);
    await expect(post(path.replace(/[^/]+$/, 'not-an-id'), secret, own)).resolves.toBe(401);
    await expect(post(path.replace(first.org, 'not-an-org'), secret, own)).resolves.toBe(401);
    await expect(post(path.replace(first.org, second.org), secret, own)).resolves.toBe(401);
    await expect(post(path, undefined, own)).resolves.toBe(401);
    await expect(post(path, `${secret}x`, own)).resolves.toBe(401);
    await expect(
      post(
        webhookOf(second.connected).path,
        secret,
        bookingEvent(second.connected.connection.externalId),
      ),
    ).resolves.toBe(401);
    await expect(
      post(path, secret, bookingEvent(second.connected.connection.externalId)),
    ).resolves.toBe(400);
    await expect(post(path, secret, { nothing: true })).resolves.toBe(400);
    await expect(
      fetch(`${address()}${path}`, {
        method: 'POST',
        headers: { 'content-type': 'application/json', 'x-pms-secret': secret },
        body: '{"event":',
      }).then(({ status }) => status),
    ).resolves.toBe(400);
    await expect(runQueuedJobs(first.org)).resolves.toEqual([]);
    await expect(runQueuedJobs(second.org)).resolves.toEqual([]);
    await expect(
      first.client.channelBooking.list({ connectionId: first.connected.connection.id }),
    ).resolves.toMatchObject({ items: [] });
    await expect(
      second.client.channelBooking.list({ connectionId: second.connected.connection.id }),
    ).resolves.toMatchObject({ items: [] });
  });
});
