import { randomUUID } from 'node:crypto';
import type { PluginMember } from '@erxes/plugin-sdk';
import { call, createRouterClient } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { router } from '#/router.ts';
import { startsMto } from '#/test/fake-mto.ts';
import { ALL, clientAs, givePmsRole, memberAs, newOrg } from '#/test/helpers.ts';

const startMto = startsMto();

/** A member whose PMS role has every permission, in an organisation on `tier` of PMS on erxes.io. */
const onTier = async (tier: PluginMember['tier'], saas = true): Promise<PluginMember> => {
  const member = { ...memberAs(newOrg()), saas, tier };

  await givePmsRole(member.orgId, member.userId, member.permissions);

  return member;
};

const meOf = (member: PluginMember) =>
  createRouterClient(router, { context: { member } }).settings.me();

const planRequired = (tier: 'plus' | 'pro') => ({
  defined: true,
  code: 'PLAN_REQUIRED',
  data: { tier },
});

describe('the erxes.io tier', () => {
  it('gives Starter with an active MTO membership the front office and nothing from Plus or Pro', async () => {
    const member = await onTier('free');
    const mto = await startMto();

    mto.state.membership = { active: true, status: 'active', validUntil: null };
    await clientAs(member.orgId).mto.connect({ code: mto.code });

    const { permissions } = await meOf(member);

    expect(permissions).toContain(PERMISSIONS.reservationManage);
    expect(permissions).toContain(PERMISSIONS.folioCharge);
    expect(permissions).toContain(PERMISSIONS.mtoRegistration);
    expect(permissions).not.toContain(PERMISSIONS.housekeepingView);
    expect(permissions).not.toContain(PERMISSIONS.reportView);
    expect(permissions).not.toContain(PERMISSIONS.channelView);
    await expect(
      createRouterClient(router, { context: { member } }).property.list(),
    ).resolves.toMatchObject({ items: [] });
    await expect(
      call(router.housekeeping.list, { propertyId: randomUUID() }, { context: { member } }),
    ).rejects.toMatchObject(planRequired('pro'));
    await expect(call(router.channel.account, {}, { context: { member } })).rejects.toMatchObject(
      planRequired('pro'),
    );
  });

  it('adds room service and reports on Plus, not Pro', async () => {
    const member = await onTier('plus');
    const { permissions } = await meOf(member);

    expect(permissions).toContain(PERMISSIONS.serviceWork);
    expect(permissions).not.toContain(PERMISSIONS.housekeepingView);
    expect(permissions).not.toContain(PERMISSIONS.maintenanceManage);
    expect(permissions).toContain(PERMISSIONS.reportView);
    expect(permissions).not.toContain(PERMISSIONS.channelManage);
    expect(permissions).not.toContain(PERMISSIONS.checkWork);
    await expect(
      call(router.housekeeping.list, { propertyId: randomUUID() }, { context: { member } }),
    ).rejects.toMatchObject(planRequired('pro'));
  });

  it('gives Pro everything', async () => {
    expect((await meOf(await onTier('pro'))).permissions.toSorted()).toEqual(ALL.toSorted());
  });

  it('treats a SaaS organisation without a tier as Starter', async () => {
    expect((await meOf(await onTier(null))).permissions).not.toContain(
      PERMISSIONS.housekeepingView,
    );
  });

  it('never limits a self-hosted installation', async () => {
    expect((await meOf(await onTier(null, false))).permissions.toSorted()).toEqual(ALL.toSorted());
  });

  it('still asks for the permission a role leaves out', async () => {
    const member: PluginMember = {
      ...memberAs(newOrg(), [PERMISSIONS.view]),
      saas: true,
      tier: 'pro',
    };

    await expect(call(router.channel.account, {}, { context: { member } })).rejects.toMatchObject({
      defined: true,
      code: 'NOT_ALLOWED',
    });
  });
});
