/**
 * Calls a 4.0 plugin's member REST API as a signed-in member: core's session (from email and
 * password, or an organisation API key) buys a 5-minute plugin session. The same key calls
 * core's own REST API too.
 *
 *   ERXES_URL=https://<org>.os.erxes.io  ERXES_EMAIL=...  ERXES_PASSWORD=...
 *     [ERXES_SUBDOMAIN=<org>] [ERXES_2FA_CODE=123456] [PLUGIN_API_URL=override]
 *   or ERXES_URL=...  ERXES_API_KEY=...
 */
import { z } from 'zod';

type Route = { method: string; path: string };

const Session = z.object({
  token: z.string(),
  expiresAt: z.string(),
  apiUrl: z.string().nullish(),
});

const Operation = z.object({ operationId: z.string().optional() });
const ApiDoc = z.object({ paths: z.record(z.string(), z.record(z.string(), Operation)) });

// The plugin's origin: core hands out `<origin>/api` or `<origin>`.
const originOf = (url: string) => url.replace(/\/+$/, '').replace(/\/api$/, '');

const SignIn = z.union([
  z.object({ twoFactorRequired: z.literal(true), challenge: z.string() }),
  z.looseObject({ twoFactorRequired: z.literal(false).optional() }),
]);

type AuthBody =
  | { email?: string; password?: string; subdomain?: string }
  | { challenge: string; code: string };

const postAuth = (core: string, path: string, body: AuthBody) =>
  fetch(`${core}/core/v1/auth${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

const cookieOf = (response: Response) =>
  /erxes_session=([^;]+)/.exec(response.headers.get('set-cookie') ?? '')?.[1];

/** The member's core session token: it comes back only as the `erxes_session` cookie. */
const signIn = async (core: string) => {
  const { ERXES_EMAIL: email, ERXES_PASSWORD: password, ERXES_SUBDOMAIN: subdomain } = process.env;

  let response = await postAuth(core, '/sign-in', {
    email,
    password,
    ...(subdomain ? { subdomain } : {}),
  });

  if (!response.ok) throw new Error(`Sign-in: ${response.status} ${await response.text()}`);

  const body = SignIn.parse(await response.json());

  if (body.twoFactorRequired) {
    const code = process.env.ERXES_2FA_CODE;

    if (!code) throw new Error('This account uses two-factor sign-in: set ERXES_2FA_CODE');

    response = await postAuth(core, '/sign-in/2fa', { challenge: body.challenge, code });

    if (!response.ok) {
      throw new Error(`Two-factor sign-in: ${response.status} ${await response.text()}`);
    }
  }

  const token = cookieOf(response);

  if (!token) throw new Error('Sign-in returned no session cookie');

  return token;
};

export const pluginApi = async () => {
  const name = 'pms';
  const coreUrl = process.env.ERXES_URL?.replace(/\/$/, '');
  const { ERXES_API_KEY, ERXES_EMAIL, ERXES_PASSWORD } = process.env;

  if (!coreUrl || !(ERXES_API_KEY || (ERXES_EMAIL && ERXES_PASSWORD))) {
    console.error(
      'Set ERXES_URL and ERXES_EMAIL + ERXES_PASSWORD (a member of the destination organisation with the PMS import permission), or ERXES_API_KEY',
    );
    process.exit(2);
  }

  const key = ERXES_API_KEY || (await signIn(coreUrl));

  let token = '';
  let expiresAt = 0;
  let origin = process.env.PLUGIN_API_URL ? originOf(process.env.PLUGIN_API_URL) : '';

  const session = async () => {
    if (token && Date.now() < expiresAt - 60_000) return token;

    const response = await fetch(`${coreUrl}/core/v1/plugins/${name}/session`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}` },
    });

    if (!response.ok)
      throw new Error(`Session for ${name}: ${response.status} ${await response.text()}`);

    const body = Session.parse(await response.json());

    token = body.token;
    expiresAt = new Date(body.expiresAt).getTime();
    origin ||= body.apiUrl ? originOf(body.apiUrl) : '';

    if (!origin) throw new Error(`Core gave no address for ${name}: set PLUGIN_API_URL`);

    return token;
  };

  await session();

  // The plugin's own OpenAPI document says where each procedure lives.
  const spec = await fetch(`${origin}/api/openapi/member.json`);

  if (!spec.ok) throw new Error(`PMS API reference returned ${spec.status}`);
  const doc = ApiDoc.parse(await spec.json());
  const routes = new Map<string, Route>();

  for (const [path, item] of Object.entries(doc.paths)) {
    for (const [method, operation] of Object.entries(item)) {
      if (operation.operationId)
        routes.set(operation.operationId, { method: method.toUpperCase(), path });
    }
  }

  if (!routes.has('reservation.import'))
    throw new Error('Deploy the PMS reservation import before loading a plan.');

  const plugin = async (procedure: string, input: unknown): Promise<unknown> => {
    const route = routes.get(procedure);

    if (!route) throw new Error(`PMS does not expose ${procedure}`);

    const response = await fetch(`${origin}/api${route.path}`, {
      method: route.method,
      headers: { authorization: `Bearer ${await session()}`, 'content-type': 'application/json' },
      ...(route.method === 'GET' ? {} : { body: JSON.stringify(input) }),
    });

    const text = await response.text();

    if (!response.ok) {
      const error = new Error(`${procedure}: ${response.status} ${text.slice(0, 500)}`);

      Object.assign(error, { status: response.status, body: text });
      throw error;
    }

    return JSON.parse(text);
  };

  const core = async (method: string, path: string, body?: unknown): Promise<unknown> => {
    const response = await fetch(`${coreUrl}/core/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

    const text = await response.text();

    if (!response.ok)
      throw new Error(`core ${method} ${path}: ${response.status} ${text.slice(0, 500)}`);

    return text ? JSON.parse(text) : null;
  };

  /** A path core answers with (a local signed upload, say) as a full address. */
  const coreAddress = (path: string) => new URL(path, `${coreUrl}/`).href;

  return { plugin, core, coreAddress };
};

const Members = z.object({
  data: z.array(z.looseObject({ id: z.string(), email: z.string().nullish() })),
  pageInfo: z.object({ hasNextPage: z.boolean(), endCursor: z.string().nullable() }),
});

/** The destination organisation's members, by lower-case email. */
export const membersByEmail = async (core: (method: string, path: string) => Promise<unknown>) => {
  const members = new Map<string, string>();
  let cursor = '';

  for (let page = 0; page < 100; page += 1) {
    const body = Members.parse(
      await core('GET', `/users?limit=100${cursor ? `&cursor=${cursor}` : ''}`),
    );

    for (const user of body.data) if (user.email) members.set(user.email.toLowerCase(), user.id);

    if (!body.pageInfo.hasNextPage || !body.pageInfo.endCursor) break;
    cursor = body.pageInfo.endCursor;
  }

  return members;
};
