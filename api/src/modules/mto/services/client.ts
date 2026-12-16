import { z } from 'zod';
import {
  Job,
  type JobChange,
  JobApplications,
  Jobs,
  type Language,
  type NewJob,
  RegistrationPage,
  RemovedJob,
  type SentRegistration,
  SentAnswer,
  UploadAnswer,
} from '../models/memberPages.ts';
import {
  ConnectAnswer,
  type ConnectBody,
  MembershipAnswer,
  type Stats,
  StatsAnswer,
  StatusAnswer,
} from '../models/protocol.ts';
import { mtoUrlOf, trustedMto } from './code.ts';

const TIMEOUT_MS = 15_000;

const MESSAGE_MAX = 300;

/** A call MTO refused or never answered; `code` is MTO's (`INVALID_CODE`) or `UNREACHABLE`. */
export class MtoError extends Error {
  readonly code: string;

  constructor(code: string, message: string) {
    super(message);
    this.name = 'MtoError';
    this.code = code;
  }
}

export const untrusted = () =>
  new MtoError('UNTRUSTED_NETWORK', 'This PMS does not send to that MTO address');

const Refusal = z.object({
  code: z.string().max(100).optional(),
  message: z.string().optional(),
  issues: z
    .array(z.object({ path: z.array(z.union([z.string(), z.number()])), message: z.string() }))
    .optional(),
});

const reasonOf = ({ message, issues }: z.infer<typeof Refusal>) => {
  const [issue] = issues ?? [];

  return issue && message ? `${message}: ${issue.path.join('.')} ${issue.message}` : message;
};

const refusalOf = async (response: Response) => {
  const body = Refusal.safeParse(await response.json().catch(() => null));
  const code = (body.success && body.data.code) || `HTTP_${response.status}`;
  const message = (body.success && reasonOf(body.data)) || `MTO answered ${response.status}`;

  return new MtoError(code, message.slice(0, MESSAGE_MAX));
};

type Body = { json: unknown } | { file: File };

const sent = (body?: Body): { headers: Record<string, string>; body?: string | File } => {
  if (!body) return { headers: {} };

  if ('json' in body) {
    return { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body.json) };
  }

  return {
    headers: {
      'content-type': body.file.type,
      'x-mto-filename': encodeURIComponent(body.file.name),
    },
    body: body.file,
  };
};

const call = async (code: string, method: string, path: string, body?: Body) => {
  const base = mtoUrlOf(code);

  if (!base) throw new MtoError('INVALID_CODE', 'The saved code is not an MTO connection code');

  if (!trustedMto(base)) throw untrusted();

  const request = sent(body);

  const response = await fetch(`${base}/network/v1${path}`, {
    method,
    headers: { authorization: `Bearer ${code}`, ...request.headers },
    body: request.body ?? null,
    signal: AbortSignal.timeout(TIMEOUT_MS),
    // A listed MTO must not send PMS, with its code, to another address.
    redirect: 'error',
  }).catch((error: unknown) => {
    const reason = error instanceof Error ? error.message : String(error);

    throw new MtoError('UNREACHABLE', `Could not reach MTO: ${reason}`);
  });

  if (!response.ok) throw await refusalOf(response);

  return response;
};

const answer = async <T>(response: Response, schema: z.ZodType<T>) => {
  const parsed = schema.safeParse(await response.json().catch(() => null));

  if (!parsed.success) throw new MtoError('BAD_ANSWER', 'MTO sent an answer it should not');

  return parsed.data;
};

const query = (values: Record<string, string | number | undefined>) => {
  const params = new URLSearchParams();

  for (const [key, value] of Object.entries(values)) {
    if (value !== undefined) params.set(key, String(value));
  }

  return params.size ? `?${params.toString()}` : '';
};

/** MTO's calls (protocol v1), each sent with the whole code as the bearer token. */
export const mtoCalls = {
  connect: async (code: string, body: z.input<typeof ConnectBody>) =>
    answer(await call(code, 'POST', '/connect', { json: body }), ConnectAnswer),
  putStats: async (code: string, stats: Stats) =>
    answer(await call(code, 'PUT', '/stats', { json: stats }), StatsAnswer),
  status: async (code: string) => answer(await call(code, 'GET', '/status'), StatusAnswer),
  membership: async (code: string) =>
    answer(await call(code, 'GET', '/membership'), MembershipAnswer),
  registration: async (code: string, language: Language) =>
    answer(await call(code, 'GET', `/registration${query({ language })}`), RegistrationPage),
  startRegistration: async (code: string, language: Language) =>
    answer(await call(code, 'POST', `/registration${query({ language })}`), RegistrationPage),
  submitRegistration: async (code: string, body: SentRegistration) =>
    answer(await call(code, 'PATCH', '/registration', { json: body }), SentAnswer),
  submitRenewal: async (code: string, body: SentRegistration) =>
    answer(await call(code, 'PUT', '/registration/renewal', { json: body }), SentAnswer),
  uploadFile: async (code: string, file: File) =>
    answer(await call(code, 'POST', '/registration/files', { file }), UploadAnswer),
  jobs: async (code: string) => answer(await call(code, 'GET', '/my-jobs'), Jobs),
  createJob: async (code: string, job: NewJob) =>
    answer(await call(code, 'POST', '/my-jobs', { json: job }), Job),
  updateJob: async (code: string, id: string, change: JobChange) =>
    answer(await call(code, 'PATCH', `/my-jobs/${encodeURIComponent(id)}`, { json: change }), Job),
  removeJob: async (code: string, id: string) =>
    answer(await call(code, 'DELETE', `/my-jobs/${encodeURIComponent(id)}`), RemovedJob),
  jobApplications: async (code: string, id: string) =>
    answer(
      await call(code, 'GET', `/my-jobs/${encodeURIComponent(id)}/applications`),
      JobApplications,
    ),
  disconnect: async (code: string) => {
    await call(code, 'POST', '/disconnect');
  },
};
