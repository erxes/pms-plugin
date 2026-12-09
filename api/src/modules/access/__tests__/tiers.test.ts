import { randomUUID } from 'node:crypto';
import type { PluginMember } from '@erxes/plugin-sdk';
import { call, createRouterClient } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { router } from '#/router.ts';
import { ALL, memberAs, newOrg } from '#/test/helpers.ts';

/** A member with every permission, in an organisation on `tier` of PMS on erxes.io. */
const onTier = (tier: PluginMember['tier'], saas = true): PluginMember => ({
  ...memberAs(newOrg()),
  saas,
  tier,
});

const meOf = (member: PluginMember) =>
  createRouterClient(router, { context: { member } }).settings.me();

const planRequired = (tier: 'plus' | 'pro') => ({
  defined: true,
  code: 'PLAN_REQUIRED',
  data: { tier },
});

describe('the erxes.io tier', () => {
  it('gives Starter the front office and nothing from Plus or Pro', async () => {
    const member = onTier('free');
    const { permissions } = await meOf(member);

    expect(permissions).toContain(PERMISSIONS.reservationManage);
    expect(permissions).toContain(PERMISSIONS.folioCharge);
    expect(permissions).not.toContain(PERMISSIONS.housekeepingView);
    expect(permissions).not.toContain(PERMISSIONS.reportView);
    expect(permissions).not.toContain(PERMISSIONS.channelView);
    await expect(
      createRouterClient(router, { context: { member } }).property.list(),
    ).resolves.toMatchObject({ items: [] });
    await expect(
      call(router.housekeeping.list, { propertyId: randomUUID() }, { context: { member } }),
    ).rejects.toMatchObject(planRequired('plus'));
    await expect(call(router.channel.account, {}, { context: { member } })).rejects.toMatchObject(
      planRequired('pro'),
    );
  });

  it('adds housekeeping, maintenance, room service and reports on Plus, not Pro', async () => {
    const member = onTier('plus');
    const { permissions } = await meOf(member);

    expect(permissions).toContain(PERMISSIONS.housekeepingView);
    expect(permissions).toContain(PERMISSIONS.maintenanceManage);
    expect(permissions).toContain(PERMISSIONS.serviceWork);
    expect(permissions).toContain(PERMISSIONS.reportView);
    expect(permissions).not.toContain(PERMISSIONS.channelManage);
    expect(permissions).not.toContain(PERMISSIONS.checkWork);
    expect(permissions).not.toContain(PERMISSIONS.mtoRegistration);
    await expect(call(router.channel.account, {}, { context: { member } })).rejects.toMatchObject(
      planRequired('pro'),
    );
  });

  it('gives Pro everything', async () => {
    expect((await meOf(onTier('pro'))).permissions.toSorted()).toEqual(ALL.toSorted());
  });

  it('treats a SaaS organisation without a tier as Starter', async () => {
    expect((await meOf(onTier(null))).permissions).not.toContain(PERMISSIONS.housekeepingView);
  });

  it('never limits a self-hosted installation', async () => {
    expect((await meOf(onTier(null, false))).permissions.toSorted()).toEqual(ALL.toSorted());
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
