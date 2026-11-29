import { randomUUID } from 'node:crypto';
import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { connectedHotel } from '#/test/channels.ts';
import { channexAccount, channexOf, channexProperty, fakeChannex } from '#/test/fake-channex.ts';
import { auditEntriesOf, clientAs, hotel, newOrg } from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';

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

/** A hotel linked to a Channex property, with nothing mapped. */
const linked = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const key = channexAccount();

  await client.channel.saveKey({ environment: 'sandbox', key });

  const place = await hotel(client);
  const lodge = channexProperty(key, 'Lake Lodge');

  const { id } = await client.channel.connect({
    propertyId: place.property.id,
    mode: 'link',
    externalId: lodge.propertyId,
  });

  const room = { roomTypeId: place.roomType.id, externalId: lodge.roomTypeId };

  const rate = {
    roomTypeId: place.roomType.id,
    ratePlanId: place.plan.id,
    externalId: lodge.ratePlanId,
  };

  return { org, client, key, place, lodge, id, room, rate };
};

describe('mapping a connection', () => {
  it('refuses a room type or rate plan of another property', async () => {
    const { client, id, room, rate } = await linked();
    const other = await hotel(client);

    await expect(
      client.channel.map({
        id,
        roomMaps: [{ ...room, roomTypeId: other.roomType.id }],
        rateMaps: [],
      }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'roomTypeId' } });
    await expect(
      client.channel.map({
        id,
        roomMaps: [room],
        rateMaps: [{ ...rate, ratePlanId: other.plan.id }],
      }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'ratePlanId' } });
  });

  it('refuses a rate plan whose room type is not mapped, even beside one that is', async () => {
    const { client, place, id, room, rate } = await linked();

    const suite = await client.roomType.create({
      propertyId: place.property.id,
      code: 'STE',
      name: 'Suite',
    });

    await expect(
      client.channel.map({
        id,
        roomMaps: [room],
        rateMaps: [rate, { ...rate, roomTypeId: suite.id, externalId: randomUUID() }],
      }),
    ).rejects.toMatchObject({ code: 'NOT_MAPPED' });
  });

  it('refuses one channel id used twice, or one room type and plan mapped twice', async () => {
    const { client, id, room, rate } = await linked();

    await expect(
      client.channel.map({
        id,
        roomMaps: [room],
        rateMaps: [{ ...rate, externalId: room.externalId }],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      client.channel.map({
        id,
        roomMaps: [room],
        rateMaps: [rate, { ...rate, externalId: randomUUID() }],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('records how many it mapped and can clear them again', async () => {
    const { org, client, id, room, rate } = await linked();

    await client.channel.map({ id, roomMaps: [room], rateMaps: [rate] });

    await expect(client.channel.map({ id, roomMaps: [], rateMaps: [] })).resolves.toMatchObject({
      roomMaps: [],
      rateMaps: [],
    });

    const mapped = (await auditEntriesOf(org)).filter(
      ({ action }) => action === 'pms.channel.mapped',
    );

    expect(mapped).toEqual([
      expect.objectContaining({
        targetType: 'channel',
        targetId: id,
        changes: { roomMaps: 1, rateMaps: 1 },
      }),
      expect.objectContaining({
        targetType: 'channel',
        targetId: id,
        changes: { roomMaps: 0, rateMaps: 0 },
      }),
    ]);
  });

  it('sends nothing while mapping and every night again once selling', async () => {
    const { org, client, key, id, room, rate } = await linked();

    await client.channel.map({ id, roomMaps: [room], rateMaps: [rate] });
    await runQueuedJobs(org);

    expect(channexOf(key).availability).toEqual([]);

    await client.channel.activate({ id });
    await runQueuedJobs(org);

    const sent = channexOf(key).availability.length;

    await client.channel.map({ id, roomMaps: [{ ...room, holdBack: 1 }], rateMaps: [rate] });
    await runQueuedJobs(org);

    expect(channexOf(key).availability.length).toBeGreaterThan(sent);
  });
});

describe('the channel manager’s products', () => {
  it('lists the room types and rate plans of the connected property', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { connection, roomTypeId, ratePlanId } = await connectedHotel(client, org);

    const products = await client.channel.products({ id: connection.id });

    expect(products.roomTypes.map(({ externalId }) => externalId)).toEqual([roomTypeId]);
    expect(products.ratePlans).toEqual([
      expect.objectContaining({ externalId: ratePlanId, roomTypeExternalId: roomTypeId }),
    ]);
  });
});
