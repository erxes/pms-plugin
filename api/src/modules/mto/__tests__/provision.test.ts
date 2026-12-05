import { afterEach, describe, expect, it } from 'vite-plus/test';
import { config } from '#/config.ts';
import { integrationOf, setVaultGranted, vaultValues } from '#/test/fake-vault.ts';
import { startsMto } from '#/test/fake-mto.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';
import { Body, servedApp } from '#/test/website.ts';

const base = servedApp();

const startMto = startsMto();

afterEach(() => {
  config.mtoUrls = null;
});

const provision = async (body: Record<string, unknown>) => {
  const response = await fetch(`${base()}/api/mto-in/v1/provision`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

  return { status: response.status, body: Body.parse(await response.json()) };
};

/** A fake MTO whose code it made for `orgId` on erxes.io. */
const expecting = async (orgId: string) => {
  const mto = await startMto();

  mto.state.expectedOrgId = orgId;

  return mto;
};

describe('provisioning from MTO', () => {
  it('connects under the member name MTO gave, sends the counts, and accepts a retry', async () => {
    const orgId = newOrg();
    const mto = await expecting(orgId);
    const body = { orgId, code: mto.code, member: { name: 'Шинэ буудал ХХК' } };

    await expect(provision(body)).resolves.toEqual({ status: 202, body: { accepted: true } });

    expect(mto.calls()).toEqual(['GET /status', 'POST /connect', 'PUT /stats']);
    expect(mto.received[1]?.body).toEqual({
      member: { source: 'pms', sourceOrgId: orgId, name: 'Шинэ буудал ХХК' },
    });
    expect(vaultValues(orgId)).toEqual([mto.code]);
    expect(integrationOf(orgId, 'mto')?.state).toBe('connected');
    await expect(clientAs(orgId).mto.get()).resolves.toMatchObject({
      status: 'connected',
      lastError: null,
    });

    await expect(provision(body)).resolves.toEqual({ status: 202, body: { accepted: true } });
    expect(vaultValues(orgId)).toEqual([mto.code]);
  });

  it('refuses an MTO address that MTO_URLS does not list, before any call', async () => {
    const orgId = newOrg();
    const mto = await expecting(orgId);

    config.mtoUrls = ['https://mto.example.com/api'];

    await expect(provision({ orgId, code: mto.code })).resolves.toMatchObject({
      status: 403,
      body: { code: 'UNTRUSTED_MTO' },
    });
    expect(mto.calls()).toEqual([]);
    expect(vaultValues(orgId)).toEqual([]);
  });

  it('refuses a code made for another organisation or for none', async () => {
    const orgId = newOrg();
    const mto = await expecting('someone-else');

    await expect(provision({ orgId, code: mto.code })).resolves.toMatchObject({
      status: 403,
      body: { code: 'WRONG_ORGANIZATION' },
    });

    mto.state.expectedOrgId = null;

    await expect(provision({ orgId, code: mto.code })).resolves.toMatchObject({
      status: 403,
      body: { code: 'WRONG_ORGANIZATION' },
    });
    expect(mto.calls()).toEqual(['GET /status', 'GET /status']);
    await expect(clientAs(orgId).mto.get()).resolves.toBeNull();
  });

  it('refuses a code MTO does not know, and answers 502 while MTO is down', async () => {
    const orgId = newOrg();
    const mto = await expecting(orgId);

    await expect(provision({ orgId, code: mto.wrongCode })).resolves.toMatchObject({
      status: 401,
      body: { code: 'INVALID_CODE' },
    });
    await expect(provision({ orgId, code: 'not a code' })).resolves.toMatchObject({
      status: 401,
      body: { code: 'INVALID_CODE' },
    });

    mto.state.down = true;

    await expect(provision({ orgId, code: mto.code })).resolves.toMatchObject({
      status: 502,
      body: { code: 'MTO_UNREACHABLE' },
    });
    expect(vaultValues(orgId)).toEqual([]);
  });

  it('refuses an organisation linked with another code', async () => {
    const orgId = newOrg();
    const client = clientAs(orgId);
    const first = await startMto();
    const second = await expecting(orgId);

    await hotel(client);
    await client.mto.connect({ code: first.code });

    await expect(provision({ orgId, code: second.code })).resolves.toMatchObject({
      status: 409,
      body: { code: 'ALREADY_LINKED' },
    });
    expect(second.calls()).toEqual(['GET /status']);
    expect(vaultValues(orgId)).toEqual([first.code]);
  });

  it('answers NOT_READY until the vault scope is granted, then connects', async () => {
    const orgId = newOrg();
    const mto = await expecting(orgId);

    setVaultGranted(orgId, false);

    await expect(provision({ orgId, code: mto.code })).resolves.toMatchObject({
      status: 409,
      body: { code: 'NOT_READY' },
    });
    await expect(clientAs(orgId).mto.get()).resolves.toBeNull();

    setVaultGranted(orgId, true);

    expect((await provision({ orgId, code: mto.code })).status).toBe(202);
    await expect(clientAs(orgId).mto.get()).resolves.toMatchObject({ status: 'connected' });
  });
});
