import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { startsMto } from '#/test/fake-mto.ts';
import { ALL, clientAs, newOrg } from '#/test/helpers.ts';

const startMto = startsMto();

const member = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const mto = await startMto();

  await client.mto.connect({ code: mto.code });
  mto.state.membership = { active: true, status: 'active', validUntil: '2027-12-31' };

  return { org, client, mto };
};

describe("the company's job offers at MTO", () => {
  it('lists them with how many applied, asked with the saved code', async () => {
    const { client, mto } = await member();

    await expect(client.mto.jobs()).resolves.toMatchObject({
      items: [{ id: 'job-1', title: 'Front desk agent', status: 'published', applicationCount: 1 }],
    });
    expect(mto.calls().at(-1)).toBe('GET /my-jobs');
    expect(mto.received.at(-1)?.authorization).toBe(`Bearer ${mto.code}`);
  });

  it('posts, changes, publishes and deletes one', async () => {
    const { client, mto } = await member();

    const made = await client.mto.createJob({
      title: '  Housekeeper ',
      employmentType: 'part_time',
      salaryMin: 1_500_000,
      salaryMax: 2_000_000,
      deadline: '2027-01-31',
      requirements: ['Experience'],
    });

    expect(made).toMatchObject({ title: 'Housekeeper', status: 'draft', publishedAt: null });
    expect(mto.received.at(-1)).toMatchObject({
      method: 'POST',
      path: '/my-jobs',
      body: { title: 'Housekeeper', employmentType: 'part_time', deadline: '2027-01-31' },
    });

    await expect(
      client.mto.updateJob({ id: made.id, status: 'published', location: 'Дархан' }),
    ).resolves.toMatchObject({ status: 'published', location: 'Дархан' });
    expect(mto.received.at(-1)).toMatchObject({
      method: 'PATCH',
      path: `/my-jobs/${made.id}`,
      body: { status: 'published', location: 'Дархан' },
    });

    await expect(client.mto.removeJob({ id: made.id })).resolves.toEqual({ id: made.id });
    expect(mto.calls().at(-1)).toBe(`DELETE /my-jobs/${made.id}`);
    await expect(client.mto.jobs()).resolves.toMatchObject({ items: [{ id: 'job-1' }] });
  });

  it('refuses a salary range upside down before asking MTO', async () => {
    const { client, mto } = await member();
    const calls = mto.calls().length;

    await expect(
      client.mto.createJob({ title: 'Cook', salaryMin: 3_000_000, salaryMax: 2_000_000 }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      client.mto.updateJob({ id: 'job-1', salaryMin: 3_000_000, salaryMax: 2_000_000 }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(client.mto.updateJob({ id: 'job-1', title: ' ' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    expect(mto.calls()).toHaveLength(calls);
  });

  it("passes on MTO's refusals of a job offer", async () => {
    const { client, mto } = await member();
    const [job] = mto.state.jobs;

    if (job) job.salaryMax = 2_000_000;

    await expect(client.mto.updateJob({ id: 'job-1', salaryMin: 3_000_000 })).rejects.toMatchObject(
      {
        code: 'MTO_REFUSED',
        data: { code: 'BAD_REQUEST', reason: 'Salary from must not be greater than salary to' },
      },
    );
    await expect(client.mto.updateJob({ id: 'job-9', title: 'Cook' })).rejects.toMatchObject({
      code: 'MTO_NOT_FOUND',
      status: 404,
    });
    await expect(client.mto.removeJob({ id: 'job-9' })).rejects.toMatchObject({
      code: 'MTO_NOT_FOUND',
    });
    await expect(client.mto.jobApplications({ id: 'job-9' })).rejects.toMatchObject({
      code: 'MTO_NOT_FOUND',
    });
  });

  it('shows who applied, with their files', async () => {
    const { client, mto } = await member();

    await expect(client.mto.jobApplications({ id: 'job-1' })).resolves.toEqual({
      items: [
        {
          id: 'application-1',
          jobOfferId: 'job-1',
          name: 'Бат-Эрдэнэ',
          email: 'bat@example.mn',
          phone: '99112233',
          message: 'Хүлээн авах ажилтнаар ажиллах хүсэлтэй байна.',
          createdAt: '2026-12-10T00:00:00.000Z',
          files: [
            { id: 'file-1', name: 'cv.pdf', url: 'https://mto.example/files/file-1?signature=1' },
            { id: 'file-2', name: 'gone.pdf', url: null },
          ],
        },
      ],
    });
    expect(mto.calls().at(-1)).toBe('GET /my-jobs/job-1/applications');
  });

  it('refuses a file link that is not a web address', async () => {
    const { client, mto } = await member();
    const [application] = mto.state.applications;

    if (application) application.files = [{ id: 'file-1', name: 'cv.pdf', url: 'javascript:1' }];

    await expect(client.mto.jobApplications({ id: 'job-1' })).rejects.toMatchObject({
      code: 'MTO_REFUSED',
      data: { code: 'BAD_ANSWER' },
    });
  });

  it('opens them only while the membership is active', async () => {
    const { client, mto } = await member();

    mto.state.membership = { active: false, status: 'payment_pending', validUntil: null };

    await expect(client.mto.jobs()).rejects.toMatchObject({
      code: 'MTO_NOT_A_MEMBER',
      status: 403,
    });
    await expect(client.mto.createJob({ title: 'Cook' })).rejects.toMatchObject({
      code: 'MTO_NOT_A_MEMBER',
    });
    await expect(client.mto.jobApplications({ id: 'job-1' })).rejects.toMatchObject({
      code: 'MTO_NOT_A_MEMBER',
    });
  });

  it('refuses an organisation with no MTO code', async () => {
    await expect(clientAs(newOrg()).mto.jobs()).rejects.toMatchObject({
      code: 'MTO_NOT_CONNECTED',
    });
  });

  it('needs the MTO registration permission', async () => {
    const { org, mto } = await member();
    const calls = mto.calls().length;

    const manager = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.mtoRegistration),
    );

    await expect(manager.mto.jobs()).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(manager.mto.createJob({ title: 'Cook' })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await expect(manager.mto.removeJob({ id: 'job-1' })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await expect(manager.mto.jobApplications({ id: 'job-1' })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    expect(mto.calls()).toHaveLength(calls);
  });
});
