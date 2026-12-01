/**
 * Calls core's REST API and any 4.0 plugin's member REST API as a signed-in member, the way
 * lib/api.ts does for PMS, for a plugin named at the call. Core's session (email and password,
 * or an organisation API key) buys a 5-minute plugin session; the plugin's OpenAPI document says
 * where each procedure lives.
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

const Claims = z.looseObject({ org: z.string() });

/** The organisation a session token is for. */
const orgOf = (token: string) =>
  Claims.parse(JSON.parse(Buffer.from(token.split('.')[1] ?? '', 'base64url').toString())).org;

const Operation = z.object({ operationId: z.string().optional() });
const ApiDoc = z.object({ paths: z.record(z.string(), z.record(z.string(), Operation)) });

const SignIn = z.union([
  z.object({ twoFactorRequired: z.literal(true), challenge: z.string() }),
  z.looseObject({ twoFactorRequired: z.literal(false).optional() }),
]);

// The plugin's origin: core hands out `<origin>/api` or `<origin>`.
const originOf = (url: string) => url.replace(/\/+$/, '').replace(/\/api$/, '');

const postAuth = (core: string, path: string, body: Record<string, string | undefined>) =>
  fetch(`${core}/core/v1/auth${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

/** The member's core session token: it comes back only as the `erxes_session` cookie. */
const signIn = async (core: string) => {
  const { ERXES_EMAIL: email, ERXES_PASSWORD: password, ERXES_SUBDOMAIN: subdomain } = process.env;

  let response = await postAuth(core, '/sign-in', { email, password, subdomain });

  if (!response.ok) throw new Error(`Sign-in: ${response.status} ${await response.text()}`);

  const body = SignIn.parse(await response.json());

  if (body.twoFactorRequired) {
    const code = process.env.ERXES_2FA_CODE;

    if (!code) throw new Error('This account uses two-factor sign-in: set ERXES_2FA_CODE');

    response = await postAuth(core, '/sign-in/2fa', { challenge: body.challenge, code });

    if (!response.ok)
      throw new Error(`Two-factor sign-in: ${response.status} ${await response.text()}`);
  }

  const token = /erxes_session=([^;]+)/.exec(response.headers.get('set-cookie') ?? '')?.[1];

  if (!token) throw new Error('Sign-in returned no session cookie');

  return token;
};

/** Whether ERXES_URL and a way to sign in are set. */
export const destinationSet = () => {
  const { ERXES_URL, ERXES_API_KEY, ERXES_EMAIL, ERXES_PASSWORD } = process.env;

  return Boolean(ERXES_URL && (ERXES_API_KEY || (ERXES_EMAIL && ERXES_PASSWORD)));
};

const failed = async (what: string, response: Response) => {
  const text = await response.text();
  const error = new Error(`${what}: ${response.status} ${text.slice(0, 500)}`);

  return Object.assign(error, { status: response.status, body: text });
};

// A query value: text as it is, anything else as JSON.
const queryValue = (value: unknown) =>
  typeof value === 'string'
    ? value
    : typeof value === 'number' || typeof value === 'boolean'
      ? String(value)
      : JSON.stringify(value);

export const memberApi = async (name: string) => {
  const coreUrl = process.env.ERXES_URL?.replace(/\/$/, '');

  if (!coreUrl || !destinationSet()) {
    throw new Error(
      `Set ERXES_URL and ERXES_EMAIL + ERXES_PASSWORD (a member of the destination organisation), or ERXES_API_KEY`,
    );
  }

  const key = process.env.ERXES_API_KEY || (await signIn(coreUrl));

  const core = async (method: string, path: string, body?: unknown): Promise<unknown> => {
    const response = await fetch(`${coreUrl}/core/v1${path}`, {
      method,
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });

    if (!response.ok) throw await failed(`core ${method} ${path}`, response);

    const text = await response.text();

    return text ? JSON.parse(text) : null;
  };

  let token = '';
  let expiresAt = 0;
  let origin = process.env.PLUGIN_API_URL ? originOf(process.env.PLUGIN_API_URL) : '';

  const session = async () => {
    if (token && Date.now() < expiresAt - 60_000) return token;

    const response = await fetch(`${coreUrl}/core/v1/plugins/${name}/session`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}` },
    });

    if (!response.ok) throw await failed(`Session for ${name}`, response);

    const body = Session.parse(await response.json());

    token = body.token;
    expiresAt = new Date(body.expiresAt).getTime();
    origin ||= body.apiUrl ? originOf(body.apiUrl) : '';

    if (!origin) throw new Error(`Core gave no address for ${name}: set PLUGIN_API_URL`);

    return token;
  };

  await session();

  const spec = await fetch(`${origin}/api/openapi/member.json`);

  if (!spec.ok) throw new Error(`The ${name} API reference returned ${spec.status}`);

  const routes = new Map<string, Route>();

  for (const [path, item] of Object.entries(ApiDoc.parse(await spec.json()).paths)) {
    for (const [method, operation] of Object.entries(item)) {
      if (operation.operationId)
        routes.set(operation.operationId, { method: method.toUpperCase(), path });
    }
  }

  /** Calls a procedure by its operationId; a GET sends the input as its query. */
  const plugin = async (procedure: string, input: Record<string, unknown> = {}) => {
    const route = routes.get(procedure);

    if (!route) throw new Error(`${name} does not expose ${procedure}`);

    const query =
      route.method === 'GET'
        ? `?${new URLSearchParams(
            Object.entries(input).flatMap(([field, value]) =>
              value === undefined ? [] : [[field, queryValue(value)]],
            ),
          ).toString()}`
        : '';

    const response = await fetch(`${origin}/api${route.path}${query}`, {
      method: route.method,
      headers: { authorization: `Bearer ${await session()}`, 'content-type': 'application/json' },
      ...(route.method === 'GET' ? {} : { body: JSON.stringify(input) }),
    });

    if (!response.ok) throw await failed(procedure, response);

    return JSON.parse(await response.text()) as unknown;
  };

  return {
    core,
    plugin,
    /** The destination organisation, from the plugin session's token. */
    orgId: orgOf(token),
    exposes: (procedure: string) => routes.has(procedure),
    /** Where the plugin documents its member API. */
    specUrl: `${origin}/api/openapi/member.json`,
  };
};

export type MemberApi = Awaited<ReturnType<typeof memberApi>>;
