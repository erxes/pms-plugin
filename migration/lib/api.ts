/**
 * Calls a 4.0 plugin's member REST API the way any script does: an organisation API key
 * (Settings › Developer › API keys) buys a 5-minute plugin session from core.
 *
 *   ERXES_URL=https://<org>.os.erxes.io  ERXES_API_KEY=...  [PLUGIN_API_URL=override]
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

export const pluginApi = async () => {
  const plugin = 'pms';
  const core = process.env.ERXES_URL?.replace(/\/$/, '');
  const key = process.env.ERXES_API_KEY;

  if (!core || !key) {
    console.error(
      'Set ERXES_URL and ERXES_API_KEY (a regular key with PMS write access in the destination organisation)',
    );
    process.exit(2);
  }

  let token = '';
  let expiresAt = 0;
  let origin = process.env.PLUGIN_API_URL ? originOf(process.env.PLUGIN_API_URL) : '';

  const session = async () => {
    if (token && Date.now() < expiresAt - 60_000) return token;

    const response = await fetch(`${core}/core/v1/plugins/${plugin}/session`, {
      method: 'POST',
      headers: { authorization: `Bearer ${key}` },
    });

    if (!response.ok)
      throw new Error(`Session for ${plugin}: ${response.status} ${await response.text()}`);

    const body = Session.parse(await response.json());

    token = body.token;
    expiresAt = new Date(body.expiresAt).getTime();
    origin ||= body.apiUrl ? originOf(body.apiUrl) : '';

    if (!origin) throw new Error(`Core gave no address for ${plugin}: set PLUGIN_API_URL`);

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

  return async (procedure: string, input: unknown) => {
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

    return z.object({ id: z.string() }).parse(JSON.parse(text));
  };
};
