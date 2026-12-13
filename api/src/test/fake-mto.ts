import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { afterEach } from 'vite-plus/test';
import { z } from 'zod';

// MTO's network protocol (`/network/v1`, docs/network.md in the MTO plugin) on a local port: it
// answers each call as MTO does, keeps what it received, and refuses any code but its own.

interface Received {
  method: string;
  path: string;
  authorization: string;
  body: unknown;
}

interface Answer {
  status: number;
  body?: unknown;
}

interface MtoState {
  status: 'issued' | 'connected' | 'disconnected';
  memberName: string;
  down: boolean;
  /** The organisation the first `connect` tied the code to. */
  sourceOrgId: string | null;
  /** The organisation MTO made the code for on erxes.io; null for one staff made. */
  expectedOrgId: string | null;
  /** What `form-session` answers: the form's address, or MTO's refusal. */
  form: { url: string } | 'NO_REGISTRATION' | 'WEBSITE_NOT_SET';
  /** What `membership` answers. */
  membership: { active: boolean; status: string | null; validUntil: string | null };
}

const ConnectBody = z.object({ member: z.object({ sourceOrgId: z.string() }) });

const FormSessionBody = z.object({ page: z.string().default('registration') }).nullable();

const textOf = async (request: IncomingMessage) => {
  const chunks: Buffer[] = [];

  for await (const chunk of request)
    chunks.push(Buffer.from(z.instanceof(Uint8Array).parse(chunk)));

  return Buffer.concat(chunks).toString();
};

const refused = (status: number, code: string, message: string): Answer => ({
  status,
  body: { code, message },
});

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

const formSession = (state: MtoState, body: unknown): Answer => {
  const { status, form, membership } = state;

  if (status !== 'connected') return refused(409, 'NOT_CONNECTED', 'Connect first');

  const page = FormSessionBody.parse(body)?.page ?? 'registration';

  if (page !== 'registration' && !membership.active) {
    return refused(403, 'NOT_A_MEMBER', 'The membership is not active');
  }

  if (form === 'NO_REGISTRATION') {
    return refused(404, 'NO_REGISTRATION', 'This company has not registered on the website');
  }

  if (form === 'WEBSITE_NOT_SET') {
    return refused(409, 'WEBSITE_NOT_SET', 'The website address is not set');
  }

  const url = page === 'registration' ? form.url : form.url.replace('/registration', `/${page}`);

  return { status: 200, body: { url, expiresIn: 7200 } };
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

    if (route === 'POST /form-session') return formSession(state, body);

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
    form: { url: 'https://mto.example.com/embed/registration#session=mtos1.test' },
    membership: { active: false, status: null, validUntil: null },
  };

  const known = { code: '' };

  const respond = async (request: IncomingMessage, response: ServerResponse) => {
    const text = await textOf(request);
    const method = request.method ?? '';
    const path = (request.url ?? '').replace(/^\/api\/network\/v1/, '');
    const authorization = request.headers.authorization ?? '';
    const body: unknown = text ? JSON.parse(text) : null;

    received.push({ method, path, authorization, body });

    const answer = answersOf(state, known.code)(`${method} ${path}`, authorization, body);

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
