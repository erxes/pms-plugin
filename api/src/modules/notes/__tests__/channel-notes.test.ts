import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { bookingOf, connectedHotel, deliverRevision, revisionFor } from '#/test/channels.ts';
import { fakeChannex } from '#/test/fake-channex.ts';
import { ALL, clientAs, type Client, newOrg } from '#/test/helpers.ts';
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

type Subject = Parameters<Client['note']['forRecord']>[0]['subject'];

/** A connected hotel and one Booking.com booking it took, with the reservation it made. */
const setUp = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const connected = await connectedHotel(client, org);
  const revision = revisionFor(connected, { rooms: [{ from: 10, to: 12 }] });

  await deliverRevision(address(), org, connected, revision);

  const booking = await bookingOf(client, connected, revision);

  return {
    org,
    client,
    propertyId: connected.place.property.id,
    channel: { type: 'channel', id: connected.connection.id } satisfies Subject,
    booking: { type: 'channel_booking', id: booking.id } satisfies Subject,
    reservationId: booking.reservations[0]?.id ?? '',
  };
};

const bodiesOf = async (as: Client, subject: Subject, propertyId: string) =>
  (await as.note.forRecord({ subject, propertyId })).groups.map((group) => ({
    relation: group.relation,
    bodies: group.notes.map((note) => note.body),
  }));

const without = (permission: string) => ALL.filter((one) => one !== permission);

describe('notes on a channel and a channel booking', () => {
  it('shows a booking its own notes and those of the reservation it made', async () => {
    const { client, channel, booking, reservationId, propertyId } = await setUp();

    await client.note.add({ propertyId, subject: channel, body: 'Rates go up in June' });
    await client.note.add({ propertyId, subject: booking, body: 'Guest wrote twice' });
    await client.note.add({
      propertyId,
      subject: { type: 'reservation', id: reservationId },
      body: 'VIP',
    });

    expect(await bodiesOf(client, channel, propertyId)).toEqual([
      { relation: 'own', bodies: ['Rates go up in June'] },
    ]);
    expect(await bodiesOf(client, booking, propertyId)).toEqual([
      { relation: 'own', bodies: ['Guest wrote twice'] },
      { relation: 'reservation', bodies: ['VIP'] },
    ]);
  });

  it('refuses a member without the write permission', async () => {
    const { org, channel, booking, propertyId } = await setUp();
    const viewer = clientAs(org, without(PERMISSIONS.channelManage), `viewer-${org}`);

    await expect(
      viewer.note.add({ propertyId, subject: channel, body: 'Mine' }),
    ).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.channelManage },
    });
    await expect(
      viewer.note.add({ propertyId, subject: booking, body: 'Mine' }),
    ).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.channelManage },
    });
  });

  it("refuses a note on another organisation's record or an unknown id", async () => {
    const { client, channel, booking, propertyId } = await setUp();
    const other = clientAs(newOrg());

    await expect(
      other.note.add({ propertyId, subject: channel, body: 'Theirs' }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'channel_connection' },
    });
    await expect(
      other.note.add({ propertyId, subject: booking, body: 'Theirs' }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'channel_booking' },
    });
    await expect(
      client.note.add({
        propertyId,
        subject: { type: 'channel_booking', id: 'missing' },
        body: 'Lost',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
