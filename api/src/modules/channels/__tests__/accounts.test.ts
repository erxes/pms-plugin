import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { channelAccounts } from '#/db/schema/channels.ts';
import { channexAccount, failChannex, fakeChannex } from '#/test/fake-channex.ts';
import { integrationOf, vaultValue } from '#/test/fake-vault.ts';
import { auditEntriesOf, clientAs, hotel, newOrg } from '#/test/helpers.ts';

fakeChannex();

/** The id of the vault secret the organisation's account names. */
const secretOf = (orgId: string) =>
  withOrg(orgId, async (tx) => {
    const [row] = await tx.select({ secretId: channelAccounts.secretId }).from(channelAccounts);

    return row?.secretId ?? '';
  });

describe('the channel manager key', () => {
  it('is checked with Channex and kept in core’s vault, never in an answer', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const key = channexAccount();

    await expect(client.channel.account({})).resolves.toBeNull();

    const saved = await client.channel.saveKey({ environment: 'sandbox', key });

    expect(saved).toMatchObject({
      adapter: 'channex',
      environment: 'sandbox',
      hint: key.slice(-4),
    });
    expect(JSON.stringify(saved)).not.toContain(key);
    await expect(client.channel.account({})).resolves.toEqual(saved);
    expect(vaultValue(org, await secretOf(org))).toBe(key);
    expect(integrationOf(org, 'channex')).toEqual({ state: 'ready', count: null });
    expect(await auditEntriesOf(org)).toContainEqual(
      expect.objectContaining({
        action: 'pms.channel.key_saved',
        changes: { environment: 'sandbox', hint: key.slice(-4) },
      }),
    );
  });

  it('replaces the key in the same secret', async () => {
    const org = newOrg();
    const client = clientAs(org);

    await client.channel.saveKey({ environment: 'sandbox', key: channexAccount() });
    const secretId = await secretOf(org);
    const live = channexAccount();

    await expect(client.channel.saveKey({ environment: 'live', key: live })).resolves.toMatchObject(
      { environment: 'live', hint: live.slice(-4) },
    );
    expect(await secretOf(org)).toBe(secretId);
    expect(vaultValue(org, secretId)).toBe(live);
  });

  it('refuses a key Channex does not take and keeps nothing', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const key = channexAccount();

    await expect(
      client.channel.saveKey({ environment: 'sandbox', key: 'not-a-channex-key' }),
    ).rejects.toMatchObject({ code: 'CHANNEL_KEY_REFUSED' });
    failChannex(key, 'GET /properties/options', 503);
    await expect(client.channel.saveKey({ environment: 'sandbox', key })).rejects.toMatchObject({
      code: 'CHANNEL_DOWN',
    });
    await expect(client.channel.account({})).resolves.toBeNull();
  });

  it('is needed before PMS asks Channex anything', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    await expect(client.channel.properties({})).rejects.toMatchObject({
      code: 'NO_CHANNEL_ACCOUNT',
    });
    await expect(
      client.channel.connect({ propertyId: place.property.id, mode: 'create' }),
    ).rejects.toMatchObject({ code: 'NO_CHANNEL_ACCOUNT' });
  });

  it('is saved only by a member who manages channels', async () => {
    const org = newOrg();
    const viewer = clientAs(org, ['pms.channel.view']);

    await expect(viewer.channel.account({})).resolves.toBeNull();
    await expect(
      viewer.channel.saveKey({ environment: 'sandbox', key: channexAccount() }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });
});
