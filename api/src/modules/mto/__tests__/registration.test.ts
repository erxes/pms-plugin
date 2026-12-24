import { afterAll, beforeAll, describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { createApp } from '#/server.ts';
import { startsMto } from '#/test/fake-mto.ts';
import { ALL, clientAs, newOrg } from '#/test/helpers.ts';
import { fakeCoreSessions } from '#/test/session.ts';

const startMto = startsMto();

const connected = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const mto = await startMto();

  await client.mto.connect({ code: mto.code });

  return { org, client, mto };
};

const pdf = (bytes = 64) =>
  new File(
    [Buffer.concat([Buffer.from('%PDF-1.7\n'), Buffer.alloc(bytes)])],
    'Тусгай зөвшөөрөл.pdf',
    {
      type: 'application/pdf',
    },
  );

describe('the MTO registration page', () => {
  it('asks MTO with the saved code, in the language asked for', async () => {
    const { client, mto } = await connected();

    await expect(client.mto.registration({ language: 'en' })).resolves.toMatchObject({
      registration: { id: 'registration-1', status: 'draft' },
      form: { tabs: [{ key: 'general' }] },
      fee: { joining: 1_500_000 },
      bank: { accountNumber: '5000000000' },
    });
    expect(mto.calls().at(-1)).toBe('GET /registration?language=en');
    expect(mto.received.at(-1)?.authorization).toBe(`Bearer ${mto.code}`);

    await client.mto.registration({});

    expect(mto.calls().at(-1)).toBe('GET /registration?language=mn');
  });

  it('says why MTO refused the page', async () => {
    const { client, mto } = await connected();

    mto.state.registration = null;

    await expect(client.mto.registration({})).rejects.toMatchObject({
      code: 'MTO_NO_REGISTRATION',
      status: 404,
    });

    mto.state.status = 'issued';

    await expect(client.mto.registration({})).rejects.toMatchObject({
      code: 'MTO_NOT_CONNECTED',
    });

    mto.state.status = 'disconnected';

    await expect(client.mto.registration({})).rejects.toMatchObject({ code: 'MTO_CODE_REFUSED' });

    await mto.close();

    await expect(client.mto.registration({})).rejects.toMatchObject({ code: 'MTO_DOWN' });
  });

  it('starts the registration when the company has none', async () => {
    const { client, mto } = await connected();

    mto.state.registration = null;

    await expect(client.mto.startRegistration({ language: 'en' })).resolves.toMatchObject({
      registration: { id: 'registration-1', status: 'draft' },
    });
    expect(mto.calls().at(-1)).toBe('POST /registration?language=en');
    await expect(client.mto.registration({})).resolves.toMatchObject({
      registration: { status: 'draft' },
    });
  });

  it('refuses an answer that is not MTO’s registration page', async () => {
    const { client, mto } = await connected();

    Object.assign(mto.state.registration ?? {}, { form: 'a form' });

    await expect(client.mto.registration({})).rejects.toMatchObject({
      code: 'MTO_REFUSED',
      data: { code: 'BAD_ANSWER' },
    });
  });

  it('refuses an organisation with no MTO code, before any call', async () => {
    await expect(clientAs(newOrg()).mto.registration({})).rejects.toMatchObject({
      code: 'MTO_NOT_CONNECTED',
    });
  });
});

describe('sending the registration', () => {
  it('sends the answers and the branches chosen, once', async () => {
    const { client, mto } = await connected();
    const answers = { companyPhone: '99112233', branchAssociationJoin: 'Yes' };

    await expect(
      client.mto.submitRegistration({ answers, branchIds: ['branch-1'] }),
    ).resolves.toEqual({ registration: { id: 'registration-1', status: 'submitted' } });
    expect(mto.calls().at(-1)).toBe('PATCH /registration');
    expect(mto.received.at(-1)?.body).toEqual({ answers, branchIds: ['branch-1'] });

    await expect(client.mto.submitRegistration({ answers })).rejects.toMatchObject({
      code: 'MTO_CONFLICT',
      status: 409,
    });
  });

  it('sends again one MTO sent back', async () => {
    const { client, mto } = await connected();
    const page = mto.state.registration;

    if (!page) throw new Error('the fake MTO has no registration');

    page.registration.status = 'submitted';
    page.review = {
      status: 'rejected',
      paymentStatus: 'unpaid',
      joiningFee: null,
      renewalFee: null,
      membershipValidUntil: null,
      rejectionReason: 'The licence is missing',
      renewalForm: null,
      payment: null,
    };

    await expect(client.mto.registration({})).resolves.toMatchObject({
      review: { status: 'rejected', rejectionReason: 'The licence is missing' },
    });
    await expect(client.mto.submitRegistration({ answers: {} })).resolves.toMatchObject({
      registration: { status: 'submitted' },
    });
  });

  it('refuses more than three branches before asking MTO', async () => {
    const { client, mto } = await connected();
    const calls = mto.calls().length;

    await expect(
      client.mto.submitRegistration({ answers: {}, branchIds: ['a', 'b', 'c', 'd'] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      client.mto.submitRegistration({ answers: {}, branchIds: ['a', 'a'] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(mto.calls()).toHaveLength(calls);
  });

  it('sends the renewal only while it is due', async () => {
    const { client, mto } = await connected();

    await expect(client.mto.submitRenewal({ answers: {} })).rejects.toMatchObject({
      code: 'MTO_CONFLICT',
    });

    const page = mto.state.registration;

    if (!page) throw new Error('the fake MTO has no registration');

    page.renewalForm = { tabs: [] };

    await expect(client.mto.submitRenewal({ answers: { staffCount: '12' } })).resolves.toEqual({
      registration: { id: 'registration-1', status: 'submitted' },
    });
    expect(mto.calls().at(-1)).toBe('PUT /registration/renewal');
  });
});

describe('a registration file', () => {
  it('sends MTO the bytes, with the name and the type', async () => {
    const { client, mto } = await connected();
    const file = pdf();

    await expect(client.mto.uploadFile({ file })).resolves.toEqual({
      key: '/core/v1/files/file-1/download',
      name: 'license.pdf',
    });

    const sent = mto.received.at(-1);

    expect(mto.calls().at(-1)).toBe('POST /registration/files');
    expect(sent?.headers['content-type']).toBe('application/pdf');
    expect(decodeURIComponent(String(sent?.headers['x-mto-filename']))).toBe(
      'Тусгай зөвшөөрөл.pdf',
    );
    expect(sent?.body).toEqual(Buffer.from(await file.arrayBuffer()));
  });

  it('refuses a file over 5 MB or of another type, before asking MTO', async () => {
    const { client, mto } = await connected();
    const calls = mto.calls().length;

    await expect(client.mto.uploadFile({ file: pdf(5 * 1024 * 1024) })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(
      client.mto.uploadFile({ file: new File(['hello'], 'notes.txt', { type: 'text/plain' }) }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(mto.calls()).toHaveLength(calls);
  });
});

describe('the registration over HTTP', () => {
  let base = '';
  let server: ReturnType<ReturnType<typeof createApp>['listen']>;
  let sessionOf: Awaited<ReturnType<typeof fakeCoreSessions>>;

  beforeAll(async () => {
    sessionOf = await fakeCoreSessions();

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

  it('takes a file of almost 5 MB as a form', async () => {
    const { org, mto } = await connected();
    const token = await sessionOf(org, 'user-1', ALL);
    const form = new FormData();

    form.append('file', pdf(5 * 1024 * 1024 - 100));

    const response = await fetch(`${base}/api/v1/mto/uploadFile`, {
      method: 'POST',
      headers: { authorization: `Bearer ${token}` },
      body: form,
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ key: '/core/v1/files/file-1/download' });
    expect(mto.calls().at(-1)).toBe('POST /registration/files');
  });
});

describe('who opens the registration', () => {
  it('needs the MTO registration permission, which settings do not give', async () => {
    const { org, mto } = await connected();
    const calls = mto.calls().length;

    const manager = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.mtoRegistration),
    );

    for (const call of [
      () => manager.mto.registration({}),
      () => manager.mto.submitRegistration({ answers: {} }),
      () => manager.mto.submitRenewal({ answers: {} }),
      () => manager.mto.uploadFile({ file: pdf() }),
    ]) {
      await expect(call()).rejects.toMatchObject({
        code: 'NOT_ALLOWED',
        data: { permission: 'pms.mto.registration' },
      });
    }

    expect(mto.calls()).toHaveLength(calls);

    const applicant = clientAs(org, [PERMISSIONS.mtoRegistration, PERMISSIONS.propertyAll]);

    await expect(applicant.mto.registration({})).resolves.toMatchObject({
      registration: { status: 'draft' },
    });
    await expect(applicant.mto.get()).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });
});
