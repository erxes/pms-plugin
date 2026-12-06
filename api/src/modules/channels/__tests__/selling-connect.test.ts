import { createRouterClient } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { channexAccount, channexOf, channexProperty, fakeChannex } from '#/test/fake-channex.ts';
import { auditEntriesOf, clientAs, eventsOf, hotel, NIGHT, newOrg } from '#/test/helpers.ts';
import { router } from '#/router.ts';

fakeChannex();

const withKey = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const key = channexAccount();

  await client.channel.saveKey({ environment: 'sandbox', key });

  return { org, client, key, place: await hotel(client) };
};

/** erxes support visiting the organisation as an owner. */
const supportOf = (orgId: string) =>
  createRouterClient(router, {
    context: {
      member: {
        userId: `support-${orgId}`,
        orgId,
        role: 'owner',
        permissions: [],
        can: () => true,
        tier: 'pro',
        access: 'full',
        canChange: () => true,
        saas: true,
        support: true,
        bundles: [],
      },
    },
  });

describe('connecting a property in create mode', () => {
  it('makes a rate plan only for the room types it prices', async () => {
    const { client, key, place } = await withKey();

    const suite = await client.roomType.create({
      propertyId: place.property.id,
      code: 'STE',
      name: 'Suite',
    });

    await client.room.create({
      propertyId: place.property.id,
      roomTypeId: suite.id,
      number: '201',
    });

    const weekly = await client.ratePlan.create({
      propertyId: place.property.id,
      code: 'WEEK',
      name: 'Weekly',
    });

    await client.rate.create({ ratePlanId: weekly.id, roomTypeId: suite.id, amount: NIGHT });
    await client.ratePlan.setStatus({ id: weekly.id, status: 'active' });

    const connection = await client.channel.connect({
      propertyId: place.property.id,
      mode: 'create',
    });

    expect(
      connection.rateMaps.map(({ roomTypeId, ratePlanId }) => ({ roomTypeId, ratePlanId })),
    ).toEqual(
      expect.arrayContaining([
        { roomTypeId: place.roomType.id, ratePlanId: place.plan.id },
        { roomTypeId: suite.id, ratePlanId: weekly.id },
      ]),
    );
    expect(connection.rateMaps).toHaveLength(2);
    expect(connection.roomMaps).toHaveLength(2);
    expect(channexOf(key).ratePlans.size).toBe(2);
  });

  it('is told, published and audited as the property’s channel', async () => {
    const { org, client, place } = await withKey();

    const connection = await client.channel.connect({
      propertyId: place.property.id,
      mode: 'create',
    });

    expect(await eventsOf(org)).toContainEqual(
      expect.objectContaining({
        type: 'pms.channel.connected',
        entity_type: 'pms.channel',
        link: `/pms/channels/${connection.id}?property=${place.property.id}`,
        entity_id: connection.id,
        payload: { connectionId: connection.id, propertyId: place.property.id, adapter: 'channex' },
        summary: 'Test Hotel connected to the channel manager',
      }),
    );
    expect(await auditEntriesOf(org)).toContainEqual(
      expect.objectContaining({
        action: 'pms.channel.connected',
        targetType: 'channel',
        targetId: connection.id,
        changes: { externalId: connection.externalId, adapter: 'channex' },
      }),
    );

    const { items } = await client.channel.messages({ id: connection.id });

    expect(items).toContainEqual(
      expect.objectContaining({
        kind: 'setup',
        direction: 'out',
        httpStatus: null,
        error: null,
        cells: 0,
        durationMs: 0,
        payload: null,
      }),
    );
  });

  it('asks Channex nothing for a property already connected', async () => {
    const { client, key, place } = await withKey();

    await client.channel.connect({ propertyId: place.property.id, mode: 'create' });
    await expect(
      client.channel.connect({ propertyId: place.property.id, mode: 'create' }),
    ).rejects.toMatchObject({ code: 'TAKEN', data: { field: 'propertyId' } });

    expect(channexOf(key).properties.size).toBe(1);
  });
});

describe('connecting a property in link mode', () => {
  it('says why Channex refused a property it does not have', async () => {
    const { client, place } = await withKey();

    await expect(
      client.channel.connect({ propertyId: place.property.id, mode: 'link', externalId: 'nope' }),
    ).rejects.toMatchObject({
      code: 'CHANNEL_REFUSED',
      data: { reason: 'No such property in this account' },
    });
  });

  it('asks Channex nothing for a Channex property another one has', async () => {
    const { client, key, place } = await withKey();
    const lodge = channexProperty(key, 'Lake Lodge');

    await client.channel.connect({
      propertyId: place.property.id,
      mode: 'link',
      externalId: lodge.propertyId,
    });

    const other = await hotel(client);
    const webhooks = channexOf(key).webhooks.length;

    await expect(
      client.channel.connect({
        propertyId: other.property.id,
        mode: 'link',
        externalId: lodge.propertyId,
      }),
    ).rejects.toMatchObject({ code: 'TAKEN', data: { field: 'externalId' } });

    expect(channexOf(key).webhooks).toHaveLength(webhooks);
  });

  it('is refused to erxes support', async () => {
    const { org, place } = await withKey();

    await expect(
      supportOf(org).channel.connect({ propertyId: place.property.id, mode: 'create' }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED', data: { permission: 'pms.channel.manage' } });
  });
});
