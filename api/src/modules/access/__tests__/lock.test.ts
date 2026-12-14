import { randomUUID } from 'node:crypto';
import type { PluginMember } from '@erxes/plugin-sdk';
import { createRouterClient } from '@orpc/server';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { router } from '#/router.ts';
import { createApp } from '#/server.ts';
import { startsMto } from '#/test/fake-mto.ts';
import { ALL, clientAs, memberAs, newOrg } from '#/test/helpers.ts';
import { fakeCoreSessions, fakeErxesAccessTokens } from '#/test/session.ts';

const startMto = startsMto();

const ACTIVE = { active: true, status: 'active', validUntil: '2027-12-31' };

const membershipRequired = { defined: true, code: 'MEMBERSHIP_REQUIRED', status: 402 };

/** A client with every permission, in `orgId` on this plan of PMS on erxes.io. */
const onPlan = (orgId: string, saas: boolean, tier: PluginMember['tier']) =>
  createRouterClient(router, { context: { member: { ...memberAs(orgId), saas, tier } } });

/** An organisation connected to a fresh fake MTO, which answers whether it is an active member. */
const connected = async (active: boolean) => {
  const org = newOrg();
  const mto = await startMto();

  if (active) mto.state.membership = ACTIVE;

  await clientAs(org).mto.connect({ code: mto.code });

  return { org, mto };
};

afterEach(() => {
  vi.restoreAllMocks();
});

describe('the lock outside MTO', () => {
  it('never locks a self-hosted installation', async () => {
    const client = onPlan(newOrg(), false, null);

    await expect(client.settings.me()).resolves.toMatchObject({ locked: false });
    await expect(client.property.list()).resolves.toMatchObject({ items: [] });
  });

  it('locks SaaS Starter with no MTO code, but for MTO and who the member is', async () => {
    for (const tier of ['free', null] as const) {
      const client = onPlan(newOrg(), true, tier);

      await expect(client.settings.me()).resolves.toMatchObject({ locked: true });
      await expect(client.property.list()).rejects.toMatchObject(membershipRequired);
      await expect(client.staff.list()).rejects.toMatchObject(membershipRequired);
      await expect(client.mto.get()).resolves.toBeNull();
      await expect(client.mto.membership()).rejects.toMatchObject({ code: 'MTO_NOT_CONNECTED' });
    }
  });

  it('locks SaaS Starter whose membership is not active, and still opens the registration', async () => {
    const { org, mto } = await connected(false);
    const client = onPlan(org, true, 'free');

    await expect(client.settings.me()).resolves.toMatchObject({ locked: true, mtoConnected: true });
    await expect(client.reservation.list({ propertyId: randomUUID() })).rejects.toMatchObject(
      membershipRequired,
    );
    await expect(client.mto.registration({})).resolves.toMatchObject({
      registration: { status: 'draft' },
    });
    await expect(client.mto.submitRegistration({ answers: {} })).resolves.toMatchObject({
      registration: { status: 'submitted' },
    });
    await expect(client.mto.jobs()).rejects.toMatchObject({ code: 'MTO_NOT_A_MEMBER' });
    await expect(client.mto.sync()).resolves.toMatchObject({ status: 'connected' });
    expect(mto.calls()).toContain('GET /membership');
  });

  it('opens SaaS Starter with an active membership to what Starter includes', async () => {
    const { org } = await connected(true);
    const client = onPlan(org, true, 'free');

    await expect(client.settings.me()).resolves.toMatchObject({ locked: false });
    await expect(client.property.list()).resolves.toMatchObject({ items: [] });
    await expect(client.housekeeping.list({ propertyId: randomUUID() })).rejects.toMatchObject({
      code: 'PLAN_REQUIRED',
      data: { tier: 'plus' },
    });
  });

  it('opens Plus and Pro with no MTO code, and asks MTO nothing', async () => {
    for (const tier of ['plus', 'pro'] as const) {
      const client = onPlan(newOrg(), true, tier);

      await expect(client.settings.me()).resolves.toMatchObject({ locked: false });
      await expect(client.property.list()).resolves.toMatchObject({ items: [] });
    }
  });

  it('opens as soon as the membership call finds it active', async () => {
    const { org, mto } = await connected(false);
    const client = onPlan(org, true, 'free');

    await expect(client.settings.me()).resolves.toMatchObject({ locked: true });

    mto.state.membership = ACTIVE;

    await expect(client.settings.me()).resolves.toMatchObject({ locked: true });
    await expect(client.mto.membership()).resolves.toMatchObject({ active: true });
    await expect(client.settings.me()).resolves.toMatchObject({ locked: false });
  });

  it('keeps the last answer for five minutes, and while MTO does not answer', async () => {
    const { org, mto } = await connected(true);
    const client = onPlan(org, true, 'free');
    const asked = () => mto.calls().filter((call) => call === 'GET /membership').length;

    await expect(client.settings.me()).resolves.toMatchObject({ locked: false });
    await client.property.list();
    expect(asked()).toBe(1);

    const now = Date.now();

    vi.spyOn(Date, 'now').mockReturnValue(now + 6 * 60_000);
    await mto.close();

    await expect(client.settings.me()).resolves.toMatchObject({ locked: false });
  });

  it('treats an organisation MTO never answered for as no member', async () => {
    const { org, mto } = await connected(true);

    await mto.close();

    await expect(onPlan(org, true, 'free').settings.me()).resolves.toMatchObject({ locked: true });
  });

  it('locks again once MTO is disconnected', async () => {
    const { org } = await connected(true);
    const client = onPlan(org, true, 'free');

    await expect(client.settings.me()).resolves.toMatchObject({ locked: false });

    await clientAs(org).mto.remove();

    await expect(client.settings.me()).resolves.toMatchObject({ locked: true });
  });
});

describe('the lock over HTTP', () => {
  let base = '';
  let server: ReturnType<ReturnType<typeof createApp>['listen']>;
  let sessionOf: Awaited<ReturnType<typeof fakeCoreSessions>>;
  let erxesTokenOf: Awaited<ReturnType<typeof fakeErxesAccessTokens>>;

  beforeAll(async () => {
    sessionOf = await fakeCoreSessions();
    erxesTokenOf = await fakeErxesAccessTokens();

    await new Promise<void>((resolve) => {
      server = createApp().listen(0, () => resolve());
    });

    const address = server.address();

    if (!address || typeof address === 'string') throw new Error('not listening on a port');

    base = `http://127.0.0.1:${address.port}`;
  });

  afterAll(() => {
    server.close();
  });

  const post = async (path: string, body: unknown = {}) => {
    const token = await sessionOf(newOrg(), 'user-1', ALL, { saas: true, tier: 'free' });

    return fetch(`${base}/api/v1/${path}`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: JSON.stringify(body),
    });
  };

  it('answers 402 MEMBERSHIP_REQUIRED outside MTO, and MTO and the member as usual', async () => {
    const refused = await post('property/list');

    expect(refused.status).toBe(402);
    expect(await refused.json()).toMatchObject({ code: 'MEMBERSHIP_REQUIRED' });

    const me = await post('settings/me');

    expect(me.status).toBe(200);
    expect(await me.json()).toMatchObject({ locked: true });
    expect((await post('mto/get')).status).toBe(200);
  });

  it("answers MTO's pages with MTO's refusal, not the lock", async () => {
    for (const path of ['mto/registration', 'mto/jobs']) {
      const answer = await post(path);

      expect(answer.status).toBe(409);
      expect(await answer.json()).toMatchObject({ code: 'MTO_NOT_CONNECTED' });
    }
  });

  it('reads the tier from core for the staff app, whose token carries none', async () => {
    const token = await erxesTokenOf(newOrg(), 'user-1', ALL);

    const listed = await fetch(`${base}/api/v1/property/list`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
      body: '{}',
    });

    expect(listed.status).toBe(200);
  });
});
