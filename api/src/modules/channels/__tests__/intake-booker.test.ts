import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { describe, expect, it, vi } from 'vite-plus/test';
import {
  bookingOf,
  type ChannexRevision,
  type Connected,
  connectedHotel,
  deliverRevision,
  postWebhook,
  revisionFor,
  webhookOf,
} from '#/test/channels.ts';
import { channexRevision, fakeChannex } from '#/test/fake-channex.ts';
import { coreCustomers, refuseNextInCore, setCoreDown } from '#/test/fake-core.ts';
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

/** Delivers `revision` with the booker Channex names as `customer`. */
const deliverBookedBy = async (
  org: string,
  connected: Connected,
  revision: ChannexRevision,
  customer: Record<string, unknown>,
) => {
  channexRevision(connected.key, { ...revision, customer });

  const { path, secret } = webhookOf(connected);

  await postWebhook(address(), path, secret, {
    event: 'booking',
    property_id: revision.property_id,
    payload: {
      booking_id: revision.booking_id,
      property_id: revision.property_id,
      revision_id: revision.id,
    },
  });
  await runQueuedJobs(org);
};

const newBooking = (connected: Connected) =>
  revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

describe("an OTA booking's booker", () => {
  it('is named by the surname when the OTA sends no first name', async () => {
    const { org, client, connected } = await setUp();
    const revision = newBooking(connected);

    await deliverBookedBy(org, connected, revision, { name: null, surname: 'Smith' });

    await expect(bookingOf(client, connected, revision)).resolves.toMatchObject({
      state: 'applied',
    });
    expect(coreCustomers(org)).toEqual([
      expect.objectContaining({ firstName: 'Smith', lastName: null, primaryEmail: null }),
    ]);
  });

  it('leaves out an email and a phone core would refuse, and cuts a long name', async () => {
    const { org, client, connected } = await setUp();
    const revision = newBooking(connected);

    await deliverBookedBy(org, connected, revision, {
      name: 'A'.repeat(120),
      surname: 'B'.repeat(120),
      mail: 'not-an-email',
      phone: '12',
    });

    await expect(bookingOf(client, connected, revision)).resolves.toMatchObject({
      state: 'applied',
    });
    expect(coreCustomers(org)).toEqual([
      expect.objectContaining({
        firstName: 'A'.repeat(100),
        lastName: 'B'.repeat(100),
        primaryEmail: null,
        primaryPhone: null,
      }),
    ]);
  });

  it('keeps a phone that is too long out too', async () => {
    const { org, connected } = await setUp();

    await deliverBookedBy(org, connected, newBooking(connected), {
      name: 'Anna',
      phone: '1'.repeat(41),
    });

    expect(coreCustomers(org)).toEqual([expect.objectContaining({ primaryPhone: null })]);
  });

  it('is nobody when the OTA names no one, and the booking still applies', async () => {
    const { org, client, connected } = await setUp();
    const revision = newBooking(connected);

    await deliverBookedBy(org, connected, revision, { name: '', surname: '' });

    const booking = await bookingOf(client, connected, revision);

    expect(booking).toMatchObject({ state: 'applied', customerId: null });
    expect(booking.reservations).toHaveLength(1);
    expect(coreCustomers(org)).toEqual([]);
  });

  it('is nobody when core refuses the customer, and the booking still applies', async () => {
    const { org, client, connected } = await setUp();
    const revision = newBooking(connected);

    refuseNextInCore(org, new ORPCError('BAD_REQUEST', { message: 'Refused' }));
    await deliverRevision(address(), org, connected, revision);

    await expect(bookingOf(client, connected, revision)).resolves.toMatchObject({
      state: 'applied',
      customerId: null,
    });
  });

  it('waits for core when it is down: the booking is not applied yet', async () => {
    const { org, client, connected } = await setUp();
    const revision = newBooking(connected);

    setCoreDown(org, true);
    await deliverRevision(address(), org, connected, revision);
    setCoreDown(org, false);

    await expect(bookingOf(client, connected, revision)).resolves.toMatchObject({
      state: 'received',
      customerId: null,
      reservations: [],
    });
  });

  it('is made once: a later revision keeps the same customer', async () => {
    const { org, client, connected } = await setUp();
    const first = newBooking(connected);

    await deliverRevision(address(), org, connected, first);

    const { customerId } = await bookingOf(client, connected, first);

    const later = revisionFor(connected, {
      bookingId: first.booking_id,
      status: 'modified',
      rooms: [{ from: 10, to: 13, roomId: first.rooms[0]?.booking_room_id }],
      minutesLater: 1,
    });

    await deliverBookedBy(org, connected, later, { name: 'Anna', mail: 'other@example.com' });

    expect(customerId).toEqual(expect.any(String));
    await expect(bookingOf(client, connected, later)).resolves.toMatchObject({
      state: 'applied',
      customerId,
    });
    expect(coreCustomers(org)).toHaveLength(1);
  });
});

describe('an OTA revision older than the one PMS keeps', () => {
  it('changes nothing', async () => {
    const { org, client, connected } = await setUp();
    const first = newBooking(connected);

    const newer = revisionFor(connected, {
      bookingId: first.booking_id,
      status: 'modified',
      rooms: [{ from: 10, to: 13, roomId: first.rooms[0]?.booking_room_id }],
      minutesLater: 2,
    });

    const older = revisionFor(connected, {
      bookingId: first.booking_id,
      status: 'modified',
      rooms: [{ from: 10, to: 11, roomId: first.rooms[0]?.booking_room_id }],
      minutesLater: 1,
    });

    await deliverRevision(address(), org, connected, first);
    await deliverRevision(address(), org, connected, newer);
    await deliverRevision(address(), org, connected, older);

    const booking = await bookingOf(client, connected, first);

    expect(booking).toMatchObject({ revisionId: newer.id, state: 'applied' });
    await expect(
      client.reservation.get({ id: booking.reservations[0]?.id ?? '' }),
    ).resolves.toMatchObject({ checkIn: daysFromNow(10), checkOut: daysFromNow(13) });
  });
});
