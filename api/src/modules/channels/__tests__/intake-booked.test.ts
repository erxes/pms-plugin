import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import {
  bookingOf,
  type ChannexRevision,
  connectedHotel,
  decimal,
  deliverRevision,
  postWebhook,
  revisionFor,
  webhookOf,
} from '#/test/channels.ts';
import { channexRevision, fakeChannex } from '#/test/fake-channex.ts';
import { clientAs, daysFromNow, eventsOf, newOrg } from '#/test/helpers.ts';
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

type Connected = Awaited<ReturnType<typeof connectedHotel>>;

type ChannexRoom = ChannexRevision['rooms'][number];

/** Delivers `revision` with its first room changed by `edit`, the way Channex would send it. */
const deliverEdited = (
  org: string,
  connected: Connected,
  revision: ChannexRevision,
  edit: (room: ChannexRoom) => Record<string, unknown>,
) => {
  const [first, ...rest] = revision.rooms;

  if (!first) throw new Error('The revision has no room');

  return deliverRaw(org, connected, {
    ...revision,
    rooms: [{ ...first, ...edit(first) }, ...rest],
  });
};

const deliverRaw = async (
  org: string,
  connected: Connected,
  revision: Record<string, unknown> & { id: string; booking_id: string; property_id: string },
) => {
  channexRevision(connected.key, revision);

  const { path, secret } = webhookOf(connected);

  const status = await postWebhook(address(), path, secret, {
    event: 'booking',
    property_id: revision.property_id,
    payload: {
      booking_id: revision.booking_id,
      property_id: revision.property_id,
      revision_id: revision.id,
    },
  });

  await runQueuedJobs(org);

  return status;
};

const reservationOf = async (
  client: ReturnType<typeof clientAs>,
  connected: Connected,
  revision: ChannexRevision,
) => {
  const booking = await bookingOf(client, connected, revision);

  return client.reservation.get({ id: booking.reservations[0]?.id ?? '' });
};

describe('an OTA room PMS books', () => {
  it('needs attention when it leaves on the day it arrives', async () => {
    const { org, client, connected } = await setUp();
    const revision = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

    await deliverEdited(org, connected, revision, (room) => ({
      checkout_date: room.checkin_date,
    }));

    await expect(bookingOf(client, connected, revision)).resolves.toMatchObject({
      state: 'needs_attention',
      issue: { code: 'CHECK_OUT_BEFORE_CHECK_IN' },
      reservations: [],
    });
  });

  it('counts at least one adult and keeps the children', async () => {
    const { org, client, connected } = await setUp();
    const revision = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

    await deliverEdited(org, connected, revision, () => ({
      occupancy: { adults: 0, children: 2, infants: 0 },
    }));

    await expect(reservationOf(client, connected, revision)).resolves.toMatchObject({
      adults: 1,
      children: 2,
    });
  });

  it('keeps the OTA nightly prices when they add up to the room amount', async () => {
    const { org, client, connected } = await setUp();
    const revision = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

    await deliverEdited(org, connected, revision, () => ({
      days: { [daysFromNow(10)]: decimal(80_000), [daysFromNow(11)]: decimal(120_000) },
    }));

    const reservation = await reservationOf(client, connected, revision);

    expect(reservation.totalAmount).toBe(200_000);
    expect(reservation.price.nights.map((night) => night.price + night.tax)).toEqual([
      80_000, 120_000,
    ]);
  });

  it('spreads the room amount when the nights do not add up to it', async () => {
    const { org, client, connected } = await setUp();
    const revision = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

    await deliverEdited(org, connected, revision, () => ({
      days: { [daysFromNow(10)]: decimal(50_000), [daysFromNow(11)]: decimal(60_000) },
      amount: decimal(300_000),
    }));

    const reservation = await reservationOf(client, connected, revision);

    expect(reservation.totalAmount).toBe(300_000);
    expect(reservation.price.nights.map((night) => night.price + night.tax)).toEqual([
      150_000, 150_000,
    ]);
  });

  it('spreads the room amount when a night is missing', async () => {
    const { org, client, connected } = await setUp();
    const revision = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

    await deliverEdited(org, connected, revision, () => ({
      days: { [daysFromNow(10)]: decimal(200_000) },
    }));

    const reservation = await reservationOf(client, connected, revision);

    expect(reservation.totalAmount).toBe(200_000);
    expect(reservation.price.nights.map((night) => night.price + night.tax)).toEqual([
      100_000, 100_000,
    ]);
  });

  it('adds up the nights when the OTA sends no room amount', async () => {
    const { org, client, connected } = await setUp();
    const revision = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

    await deliverEdited(org, connected, revision, () => ({
      days: { [daysFromNow(10)]: decimal(70_000), [daysFromNow(11)]: decimal(90_000) },
      amount: decimal(0),
    }));

    const reservation = await reservationOf(client, connected, revision);

    expect(reservation.totalAmount).toBe(160_000);
    expect(reservation.price.nights.map((night) => night.price + night.tax)).toEqual([
      70_000, 90_000,
    ]);
  });

  it('makes the booker its primary guest', async () => {
    const { org, client, connected } = await setUp();
    const revision = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

    await deliverRevision(address(), org, connected, revision);

    const reservation = await reservationOf(client, connected, revision);

    expect(reservation.customerId).toEqual(expect.any(String));
    expect(reservation.guests).toEqual([
      expect.objectContaining({
        customerId: reservation.customerId,
        name: 'Anna Smith',
        email: 'anna@example.com',
        phone: '+97699112233',
        isPrimary: true,
      }),
    ]);
  });
});

describe('an OTA booking with more rooms than a night has', () => {
  it('is booked and reported as overbooked', async () => {
    const { org, client, connected } = await setUp();

    const revision = revisionFor(connected, {
      rooms: [
        { from: 10, to: 12 },
        { from: 10, to: 12 },
        { from: 11, to: 12 },
        { from: 10, to: 12 },
      ],
    });

    await deliverRaw(org, connected, { ...revision, ota_name: null, unique_id: null });

    const booking = await bookingOf(client, connected, revision);

    const oversold = (await eventsOf(org)).filter(
      (event) => event.type === 'pms.inventory.oversold',
    );

    expect(booking.reservations).toHaveLength(4);
    expect(oversold).toHaveLength(2);
    expect(oversold.at(-1)).toMatchObject({
      entity_type: 'pms.reservation',
      entity_id: booking.reservations[3]?.id,
      payload: {
        propertyId: connected.place.property.id,
        roomTypeId: connected.place.roomType.id,
        reservationId: booking.reservations[3]?.id,
        ota: 'the OTA',
        nights: [daysFromNow(10), daysFromNow(11)],
        short: 2,
      },
    });
    expect(oversold.at(-1)?.summary).toMatch(/ from the OTA overbooked 2 night\(s\)$/);
    expect(oversold[0]).toMatchObject({
      entity_id: booking.reservations[2]?.id,
      payload: { nights: [daysFromNow(11)], short: 1 },
    });
  });
});
