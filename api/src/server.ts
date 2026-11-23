import { bearerOf, verifyPluginSession } from '@erxes/plugin-sdk';
import { pluginOpenApi } from '@erxes/plugin-sdk/openapi';
import { OpenAPIHandler } from '@orpc/openapi/node';
import { onError } from '@orpc/server';
import { BodyLimitPlugin, RPCHandler } from '@orpc/server/node';
import cors from 'cors';
import express from 'express';
import { pinoHttp } from 'pino-http';
import { sql } from 'drizzle-orm';
import { config, PLUGIN } from '#/config.ts';
import { db } from '#/db/client.ts';
import { manifest } from '#/core.ts';
import { eventsRouter } from '#/events.ts';
import { lastResort, logFailure, notVerified } from '#/lib/failures.ts';
import { logger } from '#/runtime/logger.ts';
import { customerRouter } from '#/modules/website/procedures/customer.ts';
import { customerApi, websiteApi, websiteRouter } from '#/modules/website/http/http.ts';
import { router } from '#/router.ts';

/** No member call needs more: a larger body is refused (413) before it is read. */
const MAX_BODY = 1024 * 1024;

// The same procedures twice: RPC for the plugin UI, REST (documented below) for scripts.
const rpc = new RPCHandler(router, {
  interceptors: [onError(logFailure)],
  plugins: [new BodyLimitPlugin({ maxBodySize: MAX_BODY })],
});

const rest = new OpenAPIHandler(router, {
  interceptors: [onError(logFailure)],
  plugins: [new BodyLimitPlugin({ maxBodySize: MAX_BODY })],
});

/** Settings › Developer › API reference in core shows it (the manifest's `api.docs`). */
const memberDoc = pluginOpenApi(router, {
  plugin: PLUGIN,
  audience: 'member',
  title: manifest.title,
  version: manifest.version,
  description: manifest.description,
  server: `${config.publicUrl}/api`,
  prefix: '/v1',
});

/** `/public/v1`, outside `api.url`: what a hotel's website server calls with its portal token. */
const portalDoc = pluginOpenApi(websiteRouter, {
  plugin: PLUGIN,
  audience: 'portal',
  title: `${manifest.title} portal API`,
  version: manifest.version,
  description: "What a hotel's website server calls with its portal token (docs/public-api.md).",
  server: config.publicUrl,
  prefix: '/public/v1',
});

/** `/customer`, outside `api.url`: a guest signed in through core, from the hotel's app. */
const customerDoc = pluginOpenApi(customerRouter, {
  plugin: PLUGIN,
  audience: 'customer',
  title: `${manifest.title} customer API`,
  version: manifest.version,
  description: "A signed-in guest's own bookings (docs/public-api.md).",
  server: config.publicUrl,
  prefix: '/customer',
});

const docs = { member: memberDoc, portal: portalDoc, customer: customerDoc };

/** The member behind a request from the plugin UI, or null without a valid session token. */
const memberOf = async (authorization: string | undefined) => {
  const token = bearerOf(authorization);

  if (!token) return null;

  return verifyPluginSession(token, { coreUrl: config.coreUrl, plugin: PLUGIN }).catch(
    notVerified('A session token'),
  );
};

/** Runs `handler`'s procedures at `prefix` for the member a session token signs in. */
const signedIn =
  (prefix: `/${string}`, handler: typeof rpc | typeof rest): express.RequestHandler =>
  async (req, res, next) => {
    const member = await memberOf(req.headers.authorization);

    if (!member) {
      res.status(401).json({ message: 'Send a session token for this plugin from core' });

      return;
    }

    const { matched } = await handler.handle(req, res, { prefix, context: { member } });

    if (!matched) next();
  };

const anyOrigin = cors({ origin: true, credentials: false, maxAge: 600 });

/** The API; requests log to `log` (tests pass their own). */
export const createApp = (log = logger) => {
  const app = express();

  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(pinoHttp({ logger: log }));

  // Core's API reference fetches the documents from web at the organisation's own address.
  // They hold no secrets, so any origin may read them.
  for (const [audience, doc] of Object.entries(docs)) {
    app.get(`/api/openapi/${audience}.json`, anyOrigin, async (_req, res) => {
      res.json(await doc);
    });
  }

  // A hotel's website calls this from its own server with its API key, never from a browser.
  app.use('/public/v1', websiteApi());
  // A guest's own app or site calls this from the browser with core's customer token.
  app.use('/customer', customerApi());
  // The plugin UI calls this API from web, at whatever address the organisation
  // uses (acme.os.erxes.io, its own domain). Any origin may: access is the
  // Bearer session token core issues, never a cookie, so CORS guards nothing here.
  app.use(['/api/rpc', '/api/v1', '/ui'], anyOrigin);

  // Answers 503 while Postgres is unreachable, so the container is restarted or taken out.
  app.get('/health', async (_req, res) => {
    try {
      await db.execute(sql`select 1`);
      res.json({ ok: true });
    } catch (error) {
      logger.error({ err: error }, 'Health check: the database did not answer');
      res.status(503).json({ ok: false });
    }
  });

  app.use('/api', eventsRouter());

  // A 5-minute session token core issued for this member and plugin: erxes-ui's pluginFetch
  // adds it, and a script gets one from core with an API key.
  app.use('/api/rpc', signedIn('/api/rpc', rpc));
  app.use('/api/v1', signedIn('/api/v1', rest));

  if (config.uiDir) app.use('/ui', express.static(config.uiDir));

  app.use(lastResort);

  return app;
};
