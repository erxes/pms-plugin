import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { pushDevices } from '#/db/schema/pushDevices.ts';
import { createRouterClient } from '@orpc/server';
import { router } from '#/router.ts';
import { clientAs, memberAs, newOrg } from '#/test/helpers.ts';
import { devicesOf, forgetDevices } from '../services/devices.ts';

const TOKEN = 'ExponentPushToken[abc123]';

const phone = { token: TOKEN, platform: 'android', locale: 'mn' } as const;

describe('push devices', () => {
  it('registers a phone for the member', async () => {
    const org = newOrg();

    await expect(clientAs(org, [], 'a').device.register(phone)).resolves.toEqual({ ok: true });

    expect(await devicesOf(org, ['a'])).toEqual([{ token: TOKEN, userId: 'a', locale: 'mn' }]);
  });

  it('moves a token to the member who signed in last', async () => {
    const org = newOrg();

    await clientAs(org, [], 'a').device.register(phone);
    await clientAs(org, [], 'b').device.register(phone);

    expect(await devicesOf(org, ['a'])).toEqual([]);
    expect(await devicesOf(org, ['b'])).toEqual([{ token: TOKEN, userId: 'b', locale: 'mn' }]);
  });

  it('refreshes the locale when registering again', async () => {
    const org = newOrg();
    const client = clientAs(org, [], 'a');

    await client.device.register(phone);
    await client.device.register({ ...phone, locale: 'en' });

    expect(await devicesOf(org, ['a'])).toEqual([{ token: TOKEN, userId: 'a', locale: 'en' }]);
  });

  it('refreshes last_seen_at and platform when registering again', async () => {
    const org = newOrg();
    const client = clientAs(org, [], 'a');
    const rowOf = () => withOrg(org, (tx) => tx.select().from(pushDevices));

    await client.device.register(phone);

    const [first] = await rowOf();

    await client.device.register({ ...phone, platform: 'ios' });

    const rows = await rowOf();

    expect(rows).toHaveLength(1);
    expect(rows[0]?.platform).toBe('ios');
    expect(rows[0]?.lastSeenAt.getTime()).toBeGreaterThan(first?.lastSeenAt.getTime() ?? Infinity);
  });

  it('unregisters only the caller’s token', async () => {
    const org = newOrg();

    await clientAs(org, [], 'a').device.register(phone);
    await clientAs(org, [], 'b').device.unregister({ token: TOKEN });

    expect(await devicesOf(org, ['a'])).toHaveLength(1);

    await clientAs(org, [], 'a').device.unregister({ token: TOKEN });

    expect(await devicesOf(org, ['a'])).toEqual([]);
  });

  it('refuses a token that is not an Expo push token', async () => {
    for (const token of ['not-a-token', 'ExponentPushToken[']) {
      await expect(
        clientAs(newOrg(), [], 'a').device.register({ ...phone, token }),
      ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    }
  });

  it('keeps organisations apart', async () => {
    const [one, two] = [newOrg(), newOrg()];

    await clientAs(one, [], 'a').device.register(phone);

    expect(await devicesOf(two, ['a'])).toEqual([]);
  });

  it('registers a phone on a read-only plan', async () => {
    const org = newOrg();
    const member = { ...memberAs(org, [], 'a'), canChange: () => false };

    await createRouterClient(router, { context: { member } }).device.register(phone);

    expect(await devicesOf(org, ['a'])).toHaveLength(1);
  });

  it('forgets the tokens Expo no longer delivers to', async () => {
    const org = newOrg();

    await clientAs(org, [], 'a').device.register(phone);
    await forgetDevices(org, [TOKEN]);

    expect(await devicesOf(org, ['a'])).toEqual([]);
  });
});
