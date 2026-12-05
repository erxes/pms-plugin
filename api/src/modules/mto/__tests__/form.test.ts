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

describe('the MTO registration form', () => {
  it('asks MTO for the form with the saved code and answers its address', async () => {
    const { client, mto } = await connected();

    await expect(client.mto.formSession({})).resolves.toEqual({
      url: 'https://mto.example.com/embed/registration#session=mtos1.test',
      expiresIn: 7200,
    });
    expect(mto.calls().at(-1)).toBe('POST /form-session');
    expect(mto.received.at(-1)?.authorization).toBe(`Bearer ${mto.code}`);
  });

  it('accepts an http address only on this machine', async () => {
    const { client, mto } = await connected();

    mto.state.form = { url: 'http://localhost:3000/embed/registration#session=mtos1.test' };

    await expect(client.mto.formSession({})).resolves.toMatchObject({
      url: 'http://localhost:3000/embed/registration#session=mtos1.test',
    });

    mto.state.form = { url: 'http://mto.example.com/embed/registration#session=mtos1.test' };

    await expect(client.mto.formSession({})).rejects.toMatchObject({
      code: 'MTO_REFUSED',
      data: { code: 'BAD_ANSWER' },
    });

    mto.state.form = { url: 'javascript:alert(1)' };

    await expect(client.mto.formSession({})).rejects.toMatchObject({ code: 'MTO_REFUSED' });
  });

  it('says why MTO refused the form', async () => {
    const { client, mto } = await connected();

    mto.state.form = 'NO_REGISTRATION';

    await expect(client.mto.formSession({})).rejects.toMatchObject({
      code: 'MTO_NO_REGISTRATION',
      status: 404,
    });

    mto.state.form = 'WEBSITE_NOT_SET';

    await expect(client.mto.formSession({})).rejects.toMatchObject({
      code: 'MTO_WEBSITE_NOT_SET',
    });

    mto.state.status = 'issued';

    await expect(client.mto.formSession({})).rejects.toMatchObject({ code: 'MTO_NOT_CONNECTED' });

    mto.state.status = 'disconnected';

    await expect(client.mto.formSession({})).rejects.toMatchObject({ code: 'MTO_CODE_REFUSED' });

    await mto.close();

    await expect(client.mto.formSession({})).rejects.toMatchObject({ code: 'MTO_DOWN' });
  });

  it('refuses an organisation with no MTO code, before any call', async () => {
    await expect(clientAs(newOrg()).mto.formSession({})).rejects.toMatchObject({
      code: 'MTO_NOT_CONNECTED',
    });
  });

  it('needs the MTO registration permission, which settings do not give', async () => {
    const { org, mto } = await connected();
    const calls = mto.calls().length;

    const manager = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.mtoRegistration),
    );

    await expect(manager.mto.formSession({})).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: 'pms.mto.registration' },
    });
    expect(mto.calls()).toHaveLength(calls);

    const applicant = clientAs(org, [PERMISSIONS.mtoRegistration]);

    await expect(applicant.mto.formSession({})).resolves.toMatchObject({ expiresIn: 7200 });
    await expect(applicant.mto.get()).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });
});
