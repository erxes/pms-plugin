import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { startsMto } from '#/test/fake-mto.ts';
import { ALL, clientAs, newOrg } from '#/test/helpers.ts';

const startMto = startsMto();

/** An organisation connected to a fresh fake MTO. */
const connected = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const mto = await startMto();

  await client.mto.connect({ code: mto.code });

  return { org, client, mto };
};

const ACTIVE = { active: true, status: 'active', validUntil: '2027-12-31' };

describe('the MTO membership', () => {
  it('asks MTO with the saved code and answers whether it is active', async () => {
    const { client, mto } = await connected();

    await expect(client.mto.membership()).resolves.toEqual({
      active: false,
      status: null,
      validUntil: null,
    });
    expect(mto.calls().at(-1)).toBe('GET /membership');
    expect(mto.received.at(-1)?.authorization).toBe(`Bearer ${mto.code}`);

    mto.state.membership = ACTIVE;

    await expect(client.mto.membership()).resolves.toEqual(ACTIVE);
  });

  it('says why MTO did not answer', async () => {
    const { client, mto } = await connected();

    mto.state.status = 'issued';

    await expect(client.mto.membership()).rejects.toMatchObject({ code: 'MTO_NOT_CONNECTED' });

    mto.state.status = 'disconnected';

    await expect(client.mto.membership()).rejects.toMatchObject({ code: 'MTO_CODE_REFUSED' });

    await mto.close();

    await expect(client.mto.membership()).rejects.toMatchObject({ code: 'MTO_DOWN' });
  });

  it('refuses an organisation with no MTO code, before any call', async () => {
    await expect(clientAs(newOrg()).mto.membership()).rejects.toMatchObject({
      code: 'MTO_NOT_CONNECTED',
    });
  });

  it('needs the MTO registration permission', async () => {
    const { org, mto } = await connected();
    const calls = mto.calls().length;

    const manager = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.mtoRegistration),
    );

    await expect(manager.mto.membership()).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: 'pms.mto.registration' },
    });
    expect(mto.calls()).toHaveLength(calls);

    await expect(
      clientAs(org, [PERMISSIONS.mtoRegistration]).mto.membership(),
    ).resolves.toMatchObject({ active: false });
  });
});

describe("MTO's member pages", () => {
  it('asks MTO for the page it names, and for the registration with none', async () => {
    const { client, mto } = await connected();

    mto.state.membership = ACTIVE;

    await expect(client.mto.formSession({ page: 'guides' })).resolves.toEqual({
      url: 'https://mto.example.com/embed/guides#session=mtos1.test',
      expiresIn: 7200,
    });
    expect(mto.received.at(-1)?.body).toEqual({ page: 'guides' });

    await client.mto.formSession({});

    expect(mto.received.at(-1)?.body).toEqual({ page: 'registration' });
  });

  it('opens a member page only while the membership is active', async () => {
    const { client } = await connected();

    await expect(client.mto.formSession({ page: 'news' })).rejects.toMatchObject({
      code: 'MTO_NOT_A_MEMBER',
      status: 403,
    });
    await expect(client.mto.formSession({ page: 'registration' })).resolves.toMatchObject({
      expiresIn: 7200,
    });
  });
});
