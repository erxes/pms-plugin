import { type AnyProcedure, call, isProcedure, resolveContractProcedures } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { manifest } from '#/core.ts';
import { PRESETS } from '#/manifest/roles.ts';
import { router } from '#/router.ts';
import { clientAs } from '#/test/helpers.ts';

// Every procedure, found by walking the router, so a new one is covered the day it lands.
const procedures: [string, AnyProcedure][] = [];

await resolveContractProcedures({ router, path: [] }, ({ contract, path }) => {
  if (isProcedure(contract)) procedures.push([path.join('.'), contract]);
});

/**
 * What the UI asks first, to hide what the member may not do, and a member's own phone for push
 * notices: none needs a permission.
 */
const OPEN = ['settings.me', 'device.register', 'device.unregister'];

const nobody = (orgId: string) => ({
  userId: `user-${orgId}`,
  orgId,
  role: 'member' as const,
  permissions: [],
  can: () => false,
  tier: 'pro' as const,
  access: 'full' as const,
  canChange: () => true,
});

describe('every procedure', () => {
  it('is found in the router', () => {
    expect(procedures.length).toBeGreaterThan(80);
  });

  // The permission check runs before input validation, so any input reaches it.
  it.each(procedures.filter(([path]) => !OPEN.includes(path)))(
    '%s refuses a member without its permission',
    async (_path, procedure) => {
      await expect(
        call(procedure, {}, { context: { member: nobody('org-a') } }),
      ).rejects.toMatchObject({ defined: true, code: 'NOT_ALLOWED' });
    },
  );

  it('settings.me tells a member without permissions that they have none', async () => {
    expect(await clientAs('org-a', []).settings.me()).toMatchObject({ permissions: [] });
  });
});

// Core refuses the whole manifest when a set names a permission it doesn't declare.
describe('every permission set', () => {
  const declared = manifest.permissions.map(({ action }) => action);

  it.each(PRESETS)('preset $key names only declared permissions', (preset) => {
    expect(declared).toEqual(expect.arrayContaining(preset.permissions));
  });

  it.each(manifest.timelines)('timeline $type leaves who may read it to PMS', (timeline) => {
    // Core would check a permission against the core role, which holds no PMS right.
    expect(timeline).not.toHaveProperty('permission');
    expect(timeline.recordAccess).toBe(true);
  });
});
