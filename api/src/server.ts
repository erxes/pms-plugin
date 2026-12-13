import {
  bearerOf,
  type PluginMember,
  verifyErxesAccessToken,
  verifyPluginSession,
} from '@erxes/plugin-sdk';
import { pluginOpenApi, pluginRestHandler } from '@erxes/plugin-sdk/openapi';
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
import { mobileCallbackRouter } from '#/modules/access/http/mobileCallback.ts';
import { timelinesRouter } from '#/modules/access/http/timelines.ts';
import { planOf } from '#/lib/plan.ts';
import { lastResort, logFailure, notVerified } from '#/lib/failures.ts';
import { channelsRouter } from '#/modules/channels/http/webhook.ts';
import { MTO_IN_PATH, mtoInApi } from '#/modules/mto/http/provision.ts';
import { logger } from '#/runtime/logger.ts';
import { customerApi, websiteApi, websiteRouter } from '#/modules/website/http/http.ts';
import { imagesRouter } from '#/modules/website/http/images.ts';
import { withSharedErrors } from '#/lib/apiDocument.ts';
import { router } from '#/router.ts';

/** No member call needs more: a larger body is refused (413) before it is read. */
const MAX_BODY = 1024 * 1024;

// The same procedures twice: RPC for the plugin UI, REST (documented below) for scripts.
const rpc = new RPCHandler(router, {
  interceptors: [onError(logFailure)],
  plugins: [new BodyLimitPlugin({ maxBodySize: MAX_BODY })],
});

const rest = pluginRestHandler(router, {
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
}).then(withSharedErrors);

/**
 * `/portal/v1`, outside `api.url`: the hotel website's portal token from a portal key, and
 * the signed-in guest's token too on `/me` routes.
 */
const portalDoc = pluginOpenApi(websiteRouter, {
  plugin: PLUGIN,
  audience: 'portal',
  title: `${manifest.title} portal API`,
  version: manifest.version,
  description:
    "What a hotel's web and mobile apps (publishable key) and its server (secret key) call with the portal's token, from a portal key made in core; `/me` routes are the signed-in guest's (docs/public-api.md).",
  server: config.publicUrl,
  prefix: '/portal/v1',
}).then(withSharedErrors);

const docs = { member: memberDoc, portal: portalDoc };

/**
 * The member behind a request, or null without a valid token: a session token from the plugin
 * UI, or, where `allowAccessToken` is set, an access token from signing in with erxes (a mobile
 * app). The latter carries no plan, so core is asked for it. Its `tier` stays null: `Plan` leaves
 * tier out, as the website and channels members it serves pin theirs to `pro`, and nothing here
 * gates on it.
 */
const memberOf = async (
  authorization: string | undefined,
  { allowAccessToken }: { allowAccessToken: boolean },
): Promise<PluginMember | null> => {
  const token = bearerOf(authorization);

  if (!token) return null;

  // Where an access token may follow, a miss here is held back: it is logged only if both fail.
  let sessionError: unknown;

  const session = await verifyPluginSession(token, {
    coreUrl: config.coreUrl,
    plugin: PLUGIN,
  }).catch((error: unknown) => {
    if (!allowAccessToken) return notVerified('A session token')(error);

    sessionError = error;

    return null;
  });

  if (session || !allowAccessToken) return session;

  const signIn = await verifyErxesAccessToken(token, {
    coreUrl: config.coreUrl,
    plugin: PLUGIN,
  }).catch(notVerified('An access token'));

  if (!signIn) {
    notVerified('A session token')(sessionError);

    return null;
  }

  const plan = await planOf(signIn.orgId);

  return {
    ...signIn,
    ...plan,
    canChange: () => plan.access === 'full' || plan.access === 'warning',
  };
};

/**
 * Runs `handler`'s procedures at `prefix` for the member a session token signs in, or, where
 * `allowAccessToken` is set, a "Sign in with erxes" access token.
 */
const signedIn =
  (
    prefix: `/${string}`,
    handler: typeof rpc | typeof rest,
    { allowAccessToken }: { allowAccessToken: boolean },
  ): express.RequestHandler =>
  async (req, res, next) => {
    const member = await memberOf(req.headers.authorization, { allowAccessToken });

    if (!member) {
      res.status(401).json({
        message: allowAccessToken
          ? 'Send a session token for this plugin from core, or a Sign in with erxes access token'
          : 'Send a session token for this plugin from core',
      });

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

  // The hotel's portal API, for its apps (publishable key) and server (secret key); its old
  // addresses while they move.
  app.use('/portal/v1', websiteApi('/portal/v1'));
  app.use('/public/v1', websiteApi('/public/v1'));
  app.use('/customer', customerApi());
  // Room type photos for the website's <img src>: no token.
  app.use('/public/images', imagesRouter());
  // The staff app's sign-in lands here from core, then goes on to the app: no token.
  app.use('/mobile/callback', mobileCallbackRouter());
  app.use('/channels/v1', channelsRouter());
  // MTO provisioning a workspace it made for a member; MTO confirms the code, no session.
  app.use(MTO_IN_PATH, mtoInApi());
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
  app.use('/api', timelinesRouter());

  // RPC takes only the 5-minute session token core issued for this member and plugin (erxes-ui's
  // pluginFetch adds it; a script gets one from core with an API key). REST also takes a Sign in
  // with erxes access token, for apps that are not the plugin UI.
  app.use('/api/rpc', signedIn('/api/rpc', rpc, { allowAccessToken: false }));
  app.use('/api/v1', signedIn('/api/v1', rest, { allowAccessToken: true }));

  if (config.uiDir) app.use('/ui', express.static(config.uiDir));

  app.use(lastResort);

  return app;
};
