import { describe, expect, it } from 'vite-plus/test';
import { clientAs, newOrg } from '#/test/helpers.ts';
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

  it('unregisters only the caller’s token', async () => {
    const org = newOrg();

    await clientAs(org, [], 'a').device.register(phone);
    await clientAs(org, [], 'b').device.unregister({ token: TOKEN });

    expect(await devicesOf(org, ['a'])).toHaveLength(1);

    await clientAs(org, [], 'a').device.unregister({ token: TOKEN });

    expect(await devicesOf(org, ['a'])).toEqual([]);
  });

  it('refuses a token that is not an Expo push token', async () => {
    await expect(
      clientAs(newOrg(), [], 'a').device.register({ ...phone, token: 'not-a-token' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('keeps organisations apart', async () => {
    const [one, two] = [newOrg(), newOrg()];

    await clientAs(one, [], 'a').device.register(phone);

    expect(await devicesOf(two, ['a'])).toEqual([]);
  });

  it('forgets the tokens Expo no longer delivers to', async () => {
    const org = newOrg();

    await clientAs(org, [], 'a').device.register(phone);
    await forgetDevices(org, [TOKEN]);

    expect(await devicesOf(org, ['a'])).toEqual([]);
  });
});
