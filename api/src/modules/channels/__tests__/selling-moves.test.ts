import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { createRouterClient } from '@orpc/server';
import { describe, expect, it, vi } from 'vite-plus/test';
import { connectedHotel } from '#/test/channels.ts';
import {
  channexAccount,
  channexProperty,
  fakeChannex,
  revokeChannexKey,
} from '#/test/fake-channex.ts';
import { integrationOf } from '#/test/fake-vault.ts';
import { auditEntriesOf, clientAs, hotel, newOrg } from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';
import { router } from '#/router.ts';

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

/** A hotel linked to a Channex property; nothing mapped yet. */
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

  return { org, client, place, lodge, id };
};

describe('starting to sell', () => {
  it('is refused until both a room type and a rate plan are mapped', async () => {
    const { client, place, lodge, id } = await linked();

    await expect(client.channel.activate({ id })).rejects.toMatchObject({ code: 'NOT_MAPPED' });

    await client.channel.map({
      id,
      roomMaps: [{ roomTypeId: place.roomType.id, externalId: lodge.roomTypeId }],
      rateMaps: [],
    });

    await expect(client.channel.activate({ id })).rejects.toMatchObject({ code: 'NOT_MAPPED' });
    await expect(client.channel.get({ id })).resolves.toMatchObject({ status: 'mapping' });
  });

  it('records who moved it, from what to what, and shows on the integration tile', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { connection } = await connectedHotel(client, org, { activate: false });

    expect(integrationOf(org, 'channex')).toEqual({ state: 'ready', count: null });

    await client.channel.activate({ id: connection.id });

    expect(integrationOf(org, 'channex')).toEqual({ state: 'connected', count: 1 });

    await client.channel.pause({ id: connection.id });

    expect(integrationOf(org, 'channex')).toEqual({ state: 'ready', count: null });

    const moves = (await auditEntriesOf(org)).filter(({ action }) =>
      ['pms.channel.activated', 'pms.channel.paused'].includes(action),
    );

    expect(moves).toEqual([
      expect.objectContaining({
        action: 'pms.channel.activated',
        targetType: 'channel',
        targetId: connection.id,
        changes: { status: { from: 'mapping', to: 'active' } },
      }),
      expect.objectContaining({
        action: 'pms.channel.paused',
        targetType: 'channel',
        targetId: connection.id,
        changes: { status: { from: 'active', to: 'paused' } },
      }),
    ]);
  });
});

describe('pausing and syncing', () => {
  it('refuses a connection still being mapped, naming its status', async () => {
    const { client, id } = await linked();

    await expect(client.channel.pause({ id })).rejects.toMatchObject({
      code: 'WRONG_STATUS',
      data: { status: 'mapping' },
    });
    await expect(client.channel.sync({ id })).rejects.toMatchObject({
      code: 'WRONG_STATUS',
      data: { status: 'mapping' },
    });
  });

  it('pauses a failing connection and the tile counts it as needing attention until then', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { key, connection } = await connectedHotel(client, org);

    revokeChannexKey(key);
    await client.channel.sync({ id: connection.id });
    await runQueuedJobs(org);

    await expect(client.channel.get({ id: connection.id })).resolves.toMatchObject({
      status: 'failing',
    });

    await expect(client.channel.pause({ id: connection.id })).resolves.toMatchObject({
      status: 'paused',
    });
    expect(integrationOf(org, 'channex')).toEqual({ state: 'ready', count: null });
  });
});

describe('the channel manager screen', () => {
  it('opens on the connected property in the asked language', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { connection } = await connectedHotel(client, org);

    const { url } = await client.channel.screen({ id: connection.id, language: 'mn' });
    const query = new URL(url).searchParams;

    expect(query.get('property_id')).toBe(connection.externalId);
    expect(query.get('lng')).toBe('mn');
  });

  it('is refused to erxes support and for a connection that is not there', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { connection } = await connectedHotel(client, org);

    await expect(supportOf(org).channel.screen({ id: connection.id })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: 'pms.channel.manage' },
    });
    await expect(
      client.channel.screen({ id: '00000000-0000-4000-8000-000000000000' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
