import { describe, expect, it } from 'vite-plus/test';
import {
  channexAccount,
  channexChannel,
  channexOf,
  channexProperty,
  failChannex,
  fakeChannex,
} from '#/test/fake-channex.ts';
import { webhookOf } from '#/test/channels.ts';
import { auditEntriesOf, clientAs, hotel, newOrg } from '#/test/helpers.ts';

fakeChannex();

const withKey = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const key = channexAccount();

  await client.channel.saveKey({ environment: 'sandbox', key });

  return { org, client, key, place: await hotel(client) };
};

describe('connecting a property', () => {
  it('makes the property, its room types and rate plans in Channex and maps them', async () => {
    const { org, client, key, place } = await withKey();

    await client.roomType.create({ propertyId: place.property.id, code: 'EMP', name: 'Empty' });

    const connection = await client.channel.connect({
      propertyId: place.property.id,
      mode: 'create',
    });

    const made = channexOf(key);
    const [roomTypeId, roomType] = [...made.roomTypes].at(0) ?? [];
    const [ratePlanId, ratePlan] = [...made.ratePlans].at(0) ?? [];

    expect([...made.properties.values()]).toEqual([
      expect.objectContaining({ title: 'Test Hotel', currency: 'MNT' }),
    ]);
    expect(roomType).toMatchObject({ title: 'Standard', count_of_rooms: 2 });
    expect(ratePlan).toMatchObject({ title: 'Best available', room_type_id: roomTypeId });
    expect(connection).toMatchObject({
      status: 'mapping',
      externalId: [...made.properties.keys()][0],
      roomMaps: [{ roomTypeId: place.roomType.id, externalId: roomTypeId, holdBack: 0 }],
      rateMaps: [{ ratePlanId: place.plan.id, externalId: ratePlanId, markupPercent: 0 }],
    });
    expect(webhookOf({ key, connection }).path).toBe(
      `/channels/v1/channex/${org}/${connection.id}`,
    );
    expect(webhookOf({ key, connection }).secret).toMatch(/.{32,}/);

    const { items } = await client.channel.messages({ id: connection.id });

    expect(items).toContainEqual(
      expect.objectContaining({
        kind: 'setup',
        result: 'ok',
        summary: `Connected to ${connection.externalId}: 1 room types and 1 rate plans made`,
      }),
    );
    expect(await auditEntriesOf(org)).toContainEqual(
      expect.objectContaining({ action: 'pms.channel.connected', targetId: connection.id }),
    );
    await expect(
      client.channel.connect({ propertyId: place.property.id, mode: 'create' }),
    ).rejects.toMatchObject({ code: 'TAKEN', data: { field: 'propertyId' } });
  });

  it('links a property Channex already has and lists its products to map', async () => {
    const { client, key, place } = await withKey();
    const lodge = channexProperty(key, 'Lake Lodge');

    channexChannel(key, lodge.propertyId, 'BookingCom', true);
    channexChannel(key, lodge.propertyId, 'Airbnb', true);
    channexChannel(key, lodge.propertyId, 'Airbnb', true);
    channexChannel(key, lodge.propertyId, 'Expedia', false);

    await expect(client.channel.properties({})).resolves.toEqual([
      { externalId: lodge.propertyId, name: 'Lake Lodge' },
    ]);
    await expect(
      client.channel.connect({ propertyId: place.property.id, mode: 'link', externalId: 'nope' }),
    ).rejects.toMatchObject({ code: 'CHANNEL_REFUSED' });

    const connection = await client.channel.connect({
      propertyId: place.property.id,
      mode: 'link',
      externalId: lodge.propertyId,
    });

    expect(connection).toMatchObject({
      status: 'mapping',
      roomMaps: [],
      rateMaps: [],
      channels: ['Airbnb', 'BookingCom'],
    });
    expect(channexOf(key).requests.filter((route) => route === 'GET /channels')).toHaveLength(1);
    await expect(client.channel.products({ id: connection.id })).resolves.toEqual({
      roomTypes: [{ externalId: lodge.roomTypeId, name: 'Lake Lodge double' }],
      ratePlans: [
        {
          externalId: lodge.ratePlanId,
          name: 'Lake Lodge flexible',
          roomTypeExternalId: lodge.roomTypeId,
        },
      ],
    });

    const other = await hotel(client);

    await expect(
      client.channel.connect({
        propertyId: other.property.id,
        mode: 'link',
        externalId: lodge.propertyId,
      }),
    ).rejects.toMatchObject({ code: 'TAKEN', data: { field: 'externalId' } });
  });

  it('keeps a new connection usable if the initial OTA list cannot be read', async () => {
    const { client, key, place } = await withKey();

    failChannex(key, 'GET /channels', 503);

    const connection = await client.channel.connect({
      propertyId: place.property.id,
      mode: 'create',
    });

    expect(connection.channels).toEqual([]);
    channexChannel(key, connection.externalId, 'BookingCom', true);
    await client.channel.refreshChannels({ id: connection.id });
    await expect(client.channel.get({ id: connection.id })).resolves.toMatchObject({
      channels: ['BookingCom'],
    });
  });

  it('maps room types before their rate plans, once each', async () => {
    const { client, key, place } = await withKey();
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

    await expect(client.channel.map({ id, roomMaps: [], rateMaps: [rate] })).rejects.toMatchObject({
      code: 'NOT_MAPPED',
    });
    await expect(
      client.channel.map({ id, roomMaps: [room, room], rateMaps: [] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      client.channel.map({
        id,
        roomMaps: [{ ...room, holdBack: 1 }],
        rateMaps: [{ ...rate, markupPercent: 15 }],
      }),
    ).resolves.toMatchObject({
      status: 'mapping',
      roomMaps: [{ ...room, holdBack: 1, roomTypeName: 'Standard' }],
      rateMaps: [{ ...rate, markupPercent: 15, ratePlanName: 'Best available' }],
    });
  });
});

describe('selling through a connection', () => {
  it('starts after a person activates it, and can pause and sync', async () => {
    const { org, client, key, place } = await withKey();
    const lodge = channexProperty(key, 'Lake Lodge');

    const { id } = await client.channel.connect({
      propertyId: place.property.id,
      mode: 'link',
      externalId: lodge.propertyId,
    });

    await expect(client.channel.activate({ id })).rejects.toMatchObject({ code: 'NOT_MAPPED' });
    await expect(client.channel.sync({ id })).rejects.toMatchObject({ code: 'WRONG_STATUS' });
    await expect(client.channel.pause({ id })).rejects.toMatchObject({
      code: 'WRONG_STATUS',
      data: { status: 'mapping' },
    });
    await client.channel.map({
      id,
      roomMaps: [{ roomTypeId: place.roomType.id, externalId: lodge.roomTypeId }],
      rateMaps: [
        { roomTypeId: place.roomType.id, ratePlanId: place.plan.id, externalId: lodge.ratePlanId },
      ],
    });
    await expect(client.channel.activate({ id })).resolves.toMatchObject({
      status: 'active',
      activatedBy: `user-${org}`,
    });
    await expect(client.channel.activate({ id })).resolves.toMatchObject({ status: 'active' });
    await expect(client.channel.pause({ id })).resolves.toMatchObject({ status: 'paused' });
    await expect(client.channel.pause({ id })).resolves.toMatchObject({ status: 'paused' });
    await expect(client.channel.sync({ id })).resolves.toMatchObject({ fullSyncAt: null });
    await expect(client.channel.list({ propertyId: place.property.id })).resolves.toEqual([
      expect.objectContaining({ id, status: 'paused' }),
    ]);
    expect((await auditEntriesOf(org)).map(({ action }) => action)).toEqual(
      expect.arrayContaining(['pms.channel.mapped', 'pms.channel.activated', 'pms.channel.paused']),
    );

    const screen = await client.channel.screen({ id, language: 'en' });

    expect(Object.keys(screen)).toEqual(['url']);
    expect(screen.url).toContain('oauth_session_key=one-time-token');
  });
});
