import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { config } from '#/config.ts';
import { PERMISSIONS } from '#/core.ts';
import { integrationOf, vaultValues } from '#/test/fake-vault.ts';
import { startsMto } from '#/test/fake-mto.ts';
import { auditOf, clientAs, hotel, newOrg } from '#/test/helpers.ts';
import { JOB_TOKEN, serveApi } from '#/test/jobs.ts';
import { push } from '#/test/mto.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => ({
  ...(await importOriginal<typeof Sdk>()),
  verifyCoreJob: async (authorization: string | undefined, body: string) => {
    if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

    return PluginJobDelivery.parse(JSON.parse(body));
  },
}));

serveApi();

const startMto = startsMto();

const tileOf = (org: string) => integrationOf(org, 'mto')?.state;

describe('the MTO connection', () => {
  it('connects with the code, seals it in the vault and sends the counts at once', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const mto = await startMto();

    await hotel(client);
    await expect(client.mto.get()).resolves.toBeNull();

    const link = await client.mto.connect({ code: ` ${mto.code} ` });

    expect(link).toMatchObject({
      memberName: 'Тэст зочид буудал ХХК',
      status: 'connected',
      lastError: null,
    });
    expect(link.lastPushedAt).toBeInstanceOf(Date);
    expect(JSON.stringify(link)).not.toContain(mto.code);
    expect(link).not.toHaveProperty('secretId');
    await expect(client.mto.get()).resolves.toEqual(link);
    expect(vaultValues(org)).toEqual([mto.code]);
    expect(mto.calls()).toEqual(['POST /connect', 'PUT /stats']);
    expect(mto.received.every((call) => call.authorization === `Bearer ${mto.code}`)).toBe(true);
    expect(mto.received[0]?.body).toEqual({
      member: { source: 'pms', sourceOrgId: org, name: 'Test Hotel' },
    });
    expect(tileOf(org)).toBe('connected');
    expect(await auditOf(org)).toContainEqual(
      expect.objectContaining({ action: 'pms.mto.connected' }),
    );
  });

  it('keeps nothing when MTO refuses the code or does not answer', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const mto = await startMto();

    await expect(client.mto.connect({ code: mto.wrongCode })).rejects.toMatchObject({
      code: 'MTO_CODE_REFUSED',
    });
    await expect(client.mto.connect({ code: 'not a code' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await mto.close();
    await expect(client.mto.connect({ code: mto.code })).rejects.toMatchObject({
      code: 'MTO_DOWN',
    });
    await expect(client.mto.get()).resolves.toBeNull();
    expect(vaultValues(org)).toEqual([]);
  });

  it('refuses a code another organisation connected', async () => {
    const mto = await startMto();

    await clientAs(newOrg()).mto.connect({ code: mto.code });

    await expect(clientAs(newOrg()).mto.connect({ code: mto.code })).rejects.toMatchObject({
      code: 'MTO_WRONG_ORGANIZATION',
    });
  });

  it('refuses an MTO address that MTO_URLS does not list, before any call', async () => {
    const org = newOrg();
    const mto = await startMto();

    config.mtoUrls = ['https://mto.example.com/api'];

    try {
      await expect(clientAs(org).mto.connect({ code: mto.code })).rejects.toMatchObject({
        code: 'UNTRUSTED_NETWORK',
      });
    } finally {
      config.mtoUrls = null;
    }

    expect(mto.calls()).toEqual([]);
    expect(vaultValues(org)).toEqual([]);
  });

  it('keeps a refused push as the last error and tries again on the next run', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const mto = await startMto();

    await client.mto.connect({ code: mto.code });
    mto.state.down = true;

    await expect(client.mto.sync({})).resolves.toMatchObject({ lastError: 'Down for a moment' });
    expect(tileOf(org)).toBe('attention');

    mto.state.down = false;

    expect(await push(org)).toBe(204);
    await expect(client.mto.get()).resolves.toMatchObject({ lastError: null });
    expect(tileOf(org)).toBe('connected');

    mto.state.status = 'disconnected';

    expect(await push(org)).toBe(204);
    await expect(client.mto.get()).resolves.toMatchObject({
      lastError: 'This connection code is not valid: ask MTO for a new one',
    });
    expect(tileOf(org)).toBe('attention');
  });

  it('replaces the code: the new one is sealed and the old one deleted', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const first = await startMto();
    const next = await startMto();

    await client.mto.connect({ code: first.code });
    await client.mto.connect({ code: next.code });

    expect(vaultValues(org)).toEqual([next.code]);
    expect(next.calls()).toEqual(['POST /connect', 'PUT /stats']);
  });

  it('removes: disconnects, deletes the code and reports not set up', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const mto = await startMto();

    await client.mto.connect({ code: mto.code });
    await expect(client.mto.remove({})).resolves.toEqual({ ok: true });

    expect(mto.calls().at(-1)).toBe('POST /disconnect');
    expect(vaultValues(org)).toEqual([]);
    await expect(client.mto.get()).resolves.toBeNull();
    expect(tileOf(org)).toBe('not-set-up');
    await expect(client.mto.sync({})).rejects.toMatchObject({ code: 'MTO_NOT_CONNECTED' });
    await expect(client.mto.remove({})).rejects.toMatchObject({ code: 'MTO_NOT_CONNECTED' });
    expect(await auditOf(org)).toContainEqual(
      expect.objectContaining({ action: 'pms.mto.removed' }),
    );

    expect(await push(org)).toBe(204);
    expect(mto.calls().at(-1)).toBe('POST /disconnect');
  });

  it('shows each organisation only its own link and refuses members without the permission', async () => {
    const mto = await startMto();

    await clientAs(newOrg()).mto.connect({ code: mto.code });

    await expect(clientAs(newOrg()).mto.get()).resolves.toBeNull();

    const desk = clientAs(newOrg(), [PERMISSIONS.channelManage, PERMISSIONS.view]);

    await expect(desk.mto.get()).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.settingsManage },
    });
    await expect(desk.mto.connect({ code: mto.code })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
  });
});
