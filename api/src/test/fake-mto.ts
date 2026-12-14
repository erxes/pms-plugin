import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { afterEach } from 'vite-plus/test';
import { z } from 'zod';
import {
  type Answer,
  memberPage,
  refused,
  type RegistrationPage,
  registrationPage,
} from './fake-mto-pages.ts';
import { applicationOf, jobOf, jobPage } from './fake-mto-jobs.ts';

// MTO's network protocol (`/network/v1`, docs/network.md in the MTO plugin) on a local port: it
// answers each call as MTO does, keeps what it received, and refuses any code but its own.

interface Received {
  method: string;
  path: string;
  authorization: string;
  body: unknown;
  headers: IncomingMessage['headers'];
}

interface MtoState {
  status: 'issued' | 'connected' | 'disconnected';
  memberName: string;
  down: boolean;
  /** The organisation the first `connect` tied the code to. */
  sourceOrgId: string | null;
  /** The organisation MTO made the code for on erxes.io; null for one staff made. */
  expectedOrgId: string | null;
  /** What `membership` answers. */
  membership: { active: boolean; status: string | null; validUntil: string | null };
  registration: RegistrationPage | null;
  jobs: ReturnType<typeof jobOf>[];
  applications: ReturnType<typeof applicationOf>[];
}

const ConnectBody = z.object({ member: z.object({ sourceOrgId: z.string() }) });

const bytesOf = async (request: IncomingMessage) => {
  const chunks: Buffer[] = [];

  for await (const chunk of request)
    chunks.push(Buffer.from(z.instanceof(Uint8Array).parse(chunk)));

  return Buffer.concat(chunks);
};

const connected = (state: MtoState, body: unknown): Answer => {
  const { sourceOrgId } = ConnectBody.parse(body).member;

  const tiedTo = state.sourceOrgId ?? state.expectedOrgId;

  if (tiedTo && tiedTo !== sourceOrgId) {
    return refused(403, 'WRONG_ORGANIZATION', 'This code is connected to another organisation');
  }

  state.sourceOrgId = sourceOrgId;
  state.status = 'connected';

  return {
    status: 200,
    body: { network: { name: 'MTO', memberName: state.memberName }, status: state.status },
  };
};

const answersOf =
  (state: MtoState, code: string) =>
  (route: string, authorization: string, body: unknown): Answer => {
    if (state.down) return refused(503, 'DOWN', 'Down for a moment');

    if (authorization !== `Bearer ${code}` || state.status === 'disconnected') {
      return refused(
        401,
        'INVALID_CODE',
        'This connection code is not valid: ask MTO for a new one',
      );
    }

    if (route === 'POST /connect') return connected(state, body);

    if (route === 'PUT /stats') return { status: 200, body: { status: state.status, rows: 1 } };

    if (route === 'GET /status') {
      const network = { name: 'MTO', memberName: state.memberName };

      const { expectedOrgId } = state;

      return {
        status: 200,
        body: { network, status: state.status, lastSentAt: null, expectedOrgId },
      };
    }

    const page = memberPage(state, route, body) ?? jobPage(state, route, body);

    if (page) return page;

    if (route === 'GET /membership') {
      if (state.status !== 'connected') return refused(409, 'NOT_CONNECTED', 'Connect first');

      return { status: 200, body: state.membership };
    }

    if (route === 'POST /disconnect') {
      state.status = 'disconnected';

      return { status: 204 };
    }

    return refused(404, 'NOT_FOUND', 'No such call');
  };

/** A code `url` would make, with a secret MTO never issued unless it is `secret`. */
export const mtoCode = (url: string, secret = randomBytes(32).toString('base64url')) =>
  `mto1_${Buffer.from(JSON.stringify({ u: url, o: 'mto-org', c: 'link-1' })).toString('base64url')}.${secret}`;

export const fakeMto = async () => {
  const received: Received[] = [];

  const state: MtoState = {
    status: 'issued',
    memberName: 'Тэст зочид буудал ХХК',
    down: false,
    sourceOrgId: null,
    expectedOrgId: null,
    membership: { active: false, status: null, validUntil: null },
    registration: registrationPage(),
    jobs: [jobOf('job-1', 'Front desk agent')],
    applications: [applicationOf('job-1')],
  };

  const known = { code: '' };

  const respond = async (request: IncomingMessage, response: ServerResponse) => {
    const bytes = await bytesOf(request);
    const { headers } = request;
    const method = request.method ?? '';
    const path = (request.url ?? '').replace(/^\/api\/network\/v1/, '');
    const authorization = headers.authorization ?? '';
    const json = headers['content-type'] === 'application/json';
    const body: unknown = bytes.length ? (json ? JSON.parse(bytes.toString()) : bytes) : null;

    received.push({ method, path, authorization, body, headers });

    const route = `${method} ${path.split('?')[0] ?? ''}`;
    const answer = answersOf(state, known.code)(route, authorization, body);

    response.writeHead(answer.status, { 'content-type': 'application/json' });
    response.end(answer.body === undefined ? undefined : JSON.stringify(answer.body));
  };

  const server = createServer((request, response) => {
    void respond(request, response);
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('The fake MTO has no port');

  const url = `http://127.0.0.1:${address.port}/api`;

  known.code = mtoCode(url);

  return {
    url,
    code: known.code,
    /** A code for this MTO that it never made. */
    wrongCode: mtoCode(url),
    state,
    received,
    calls: () => received.map(({ method, path }) => `${method} ${path}`),
    /** The bodies of `PUT /stats`, oldest first. */
    stats: () => received.filter(({ path }) => path === '/stats').map(({ body }) => body),
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
};

export type FakeMto = Awaited<ReturnType<typeof fakeMto>>;

/** A fake MTO per test, closed after it. */
export const startsMto = () => {
  const open: FakeMto[] = [];

  afterEach(async () => {
    await Promise.all(open.splice(0).map((mto) => mto.close()));
  });

  return async () => {
    const mto = await fakeMto();

    open.push(mto);

    return mto;
  };
};
