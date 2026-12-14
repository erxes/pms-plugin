import type { z } from 'zod';
import type { JobApplications } from '#/modules/mto/models/memberPages.ts';
import { type Answer, refused } from './fake-mto-pages.ts';

type Application = z.input<typeof JobApplications>['items'][number];

type FakeJob = Record<string, unknown> & { id: string };

interface JobsState {
  status: 'issued' | 'connected' | 'disconnected';
  membership: { active: boolean };
  jobs: FakeJob[];
  applications: Application[];
}

const COMPANY = 'Тэст зочид буудал ХХК';

const SENT = '2026-12-01T00:00:00.000Z';

export const jobOf = (id: string, title: string): FakeJob => ({
  id,
  title,
  status: 'published',
  companyName: COMPANY,
  location: 'Улаанбаатар',
  employmentType: 'full_time',
  salaryMin: null,
  salaryMax: null,
  salaryCurrency: 'MNT',
  salaryNegotiable: true,
  deadline: null,
  summary: '',
  description: '',
  responsibilities: [],
  requirements: [],
  benefits: [],
  contactEmail: '',
  contactPhone: '',
  publishedAt: SENT,
  createdAt: SENT,
  updatedAt: SENT,
});

export const applicationOf = (jobOfferId: string): Application => ({
  id: 'application-1',
  jobOfferId,
  name: 'Бат-Эрдэнэ',
  email: 'bat@example.mn',
  phone: '99112233',
  message: 'Хүлээн авах ажилтнаар ажиллах хүсэлтэй байна.',
  createdAt: '2026-12-10T00:00:00.000Z',
  files: [
    { id: 'file-1', name: 'cv.pdf', url: 'https://mto.example/files/file-1?signature=1' },
    { id: 'file-2', name: 'gone.pdf', url: null },
  ],
});

const isRecord = (body: unknown): body is Record<string, unknown> =>
  typeof body === 'object' && body !== null && !Array.isArray(body);

const invalid = (field: string): Answer => ({
  status: 400,
  body: {
    code: 'INVALID_JOB_OFFER',
    message: 'The body does not match the network protocol',
    issues: [{ path: [field], message: 'Invalid input' }],
  },
});

const created = (state: JobsState, body: unknown): Answer => {
  if (!isRecord(body) || typeof body.title !== 'string' || !body.title) return invalid('title');

  const job: FakeJob = {
    ...jobOf(`job-${state.jobs.length + 1}`, body.title),
    status: 'draft',
    publishedAt: null,
    ...body,
    companyName: (typeof body.companyName === 'string' && body.companyName) || COMPANY,
  };

  state.jobs.unshift(job);

  return { status: 200, body: job };
};

const ownJob = (state: JobsState, job: FakeJob, method: string, body: unknown): Answer | null => {
  if (method === 'PATCH') {
    if (!isRecord(body) || body.title === '') return invalid('title');

    const { salaryMin, salaryMax } = { ...job, ...body };

    if (typeof salaryMin === 'number' && typeof salaryMax === 'number' && salaryMin > salaryMax) {
      return refused(400, 'BAD_REQUEST', 'Salary from must not be greater than salary to');
    }

    Object.assign(job, body);

    return { status: 200, body: job };
  }

  if (method !== 'DELETE') return null;

  state.jobs = state.jobs.filter(({ id }) => id !== job.id);

  return { status: 200, body: { id: job.id } };
};

const jobCall = (state: JobsState, route: RegExpExecArray, body: unknown): Answer | null => {
  const [, method = '', id, applications] = route;

  if (!id) {
    if (method === 'POST') return created(state, body);

    const items = state.jobs.map((job) => ({
      ...job,
      applicationCount: state.applications.filter(({ jobOfferId }) => jobOfferId === job.id).length,
    }));

    return { status: 200, body: { items } };
  }

  const job = state.jobs.find((each) => each.id === id);

  if (!job) return refused(404, 'NOT_FOUND', 'Job offer not found');

  if (!applications) return ownJob(state, job, method, body);

  const items = state.applications.filter(({ jobOfferId }) => jobOfferId === id);

  return { status: 200, body: { items } };
};

export const jobPage = (state: JobsState, route: string, body: unknown): Answer | null => {
  const found = /^(GET|POST|PATCH|DELETE) \/my-jobs(?:\/([^/]+))?(\/applications)?$/.exec(route);

  if (!found) return null;

  if (state.status !== 'connected') return refused(409, 'NOT_CONNECTED', 'Connect first');

  if (!state.membership.active) {
    return refused(403, 'NOT_A_MEMBER', 'This page opens once the membership is active');
  }

  return jobCall(state, found, body) ?? refused(404, 'NOT_FOUND', 'No such call');
};
