import { z } from 'zod';
import { type Account, ChannelError, type Failure } from '../adapter.ts';

const HOSTS = {
  live: 'https://app.channex.io',
  sandbox: 'https://staging.channex.io',
} satisfies Record<Account['environment'], string>;

const TIMEOUT_MS = 15_000;

export const hostOf = (account: Account) => HOSTS[account.environment];

const Problem = z.object({
  errors: z.object({ title: z.string().optional(), details: z.unknown().optional() }),
});

const failureOf = (status: number): Failure => {
  if (status === 401 || status === 403) return 'unauthorized';

  return status === 429 || status >= 500 ? 'retry' : 'refused';
};

const secondsOf = (value: string | null) => {
  const seconds = Number(value ?? '');

  return value && Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds) : null;
};

const reasonOf = (error: unknown) => (error instanceof Error ? error.message : 'unknown error');

const bodyOf = (text: string): unknown => {
  if (!text) return {};

  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
};

const problemOf = (body: unknown) => {
  const parsed = Problem.safeParse(body);

  if (!parsed.success) return typeof body === 'string' ? body.slice(0, 300) : 'no details';
  const { title, details } = parsed.data.errors;
  const said = details === undefined ? (title ?? '') : `${title ?? ''} ${JSON.stringify(details)}`;

  return said.trim().slice(0, 500);
};

const answerOf = async (url: string, init: RequestInit, what: string) => {
  try {
    const response = await fetch(url, init);

    return { response, body: bodyOf(await response.text()) };
  } catch (error) {
    throw new ChannelError(`Channex ${what} could not be reached: ${reasonOf(error)}`, 'retry');
  }
};

interface Call {
  method?: 'GET' | 'POST';
  body?: unknown;
}

/** One Channex call: its answer read by `schema`, or a ChannelError saying what to do next. */
export const send = async <T>(
  account: Account,
  path: string,
  schema: z.ZodType<T>,
  call: Call = {},
): Promise<T> => {
  const method = call.method ?? 'GET';
  const what = `${method} ${path.split('?')[0] ?? path}`;

  const { response, body } = await answerOf(
    `${hostOf(account)}/api/v1${path}`,
    {
      method,
      headers: {
        accept: 'application/json',
        'content-type': 'application/json',
        'user-api-key': account.key,
      },
      body: call.body === undefined ? undefined : JSON.stringify(call.body),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    },
    what,
  );

  if (!response.ok) {
    throw new ChannelError(
      `Channex ${what} answered ${response.status}: ${problemOf(body)}`,
      failureOf(response.status),
      response.status,
      secondsOf(response.headers.get('retry-after')),
    );
  }

  const parsed = schema.safeParse(body);

  if (!parsed.success) {
    throw new ChannelError(
      `Channex ${what} gave an answer PMS can't read: ${z.prettifyError(parsed.error).slice(0, 300)}`,
      'retry',
      response.status,
    );
  }

  return parsed.data;
};
