import { OpenAPIHandler } from '@orpc/openapi/node';
import { onError, ORPCError } from '@orpc/server';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { withOrg } from '#/db/client.ts';
import { websiteAccess } from '#/db/schema/website.ts';
import { logger } from '#/logger.ts';
import { keyMatches, orgOfKey } from './access.ts';
import { websiteBooking } from './booking.ts';
import { websiteCatalog } from './catalog.ts';
import { websiteReservations } from './reservations.ts';
import type { Site } from './site.ts';

export const websiteRouter = {
  ...websiteCatalog,
  holds: websiteBooking.holds,
  reservations: { ...websiteBooking.reservations, ...websiteReservations },
};

const PREFIX = '/public/v1';

const logFailure = (error: unknown) => {
  if (!(error instanceof ORPCError) || error.status >= 500) logger.error(error);
};

const unauthorized = (res: Response, message: string) => {
  res.status(401).json({ code: 'UNAUTHORIZED', status: 401, message });
};

const siteOf = async (key: string): Promise<Site | null> => {
  const orgId = orgOfKey(key);

  if (!orgId) return null;

  const [row] = await withOrg(orgId, (tx) => tx.select().from(websiteAccess));

  return row?.enabled && keyMatches(key, row.keyHash)
    ? { orgId, access: row.access, propertyIds: row.propertyIds }
    : null;
};

const sites = new WeakMap<Request, Site>();

const websiteKey = async (req: Request, res: Response, next: NextFunction) => {
  const key = req.header('x-api-key');
  const found = key ? await siteOf(key) : null;

  if (!found) return unauthorized(res, key ? 'Invalid API key' : 'API key required');

  sites.set(req, found);
  next();
};

const limit = (perMinute: number) =>
  rateLimit({
    windowMs: 60_000,
    limit: perMinute,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: (req) => sites.get(req)?.orgId ?? 'unknown',
    validate: { keyGeneratorIpFallback: false },
    message: {
      code: 'RATE_LIMITED',
      status: 429,
      message: 'Too many requests, try again in a minute',
    },
  });

/** `/public/v1`: what a hotel's website calls with its API key, server to server. */
export const websiteApi = () => {
  const router = express.Router();
  const handler = new OpenAPIHandler(websiteRouter, { interceptors: [onError(logFailure)] });

  router.use(websiteKey);
  router.use(limit(1200));
  router.post(['/holds', '/reservations'], limit(120));
  router.post(['/reservations/lookup', '/reservations/pay', '/reservations/cancel'], limit(60));
  router.use(async (req, res, next) => {
    const site = sites.get(req);

    if (!site) return unauthorized(res, 'API key required');

    const { matched } = await handler.handle(req, res, { prefix: PREFIX, context: { site } });

    if (!matched) next();
  });
  router.use((_req, res) => {
    res.status(404).json({ code: 'NOT_FOUND', status: 404, message: 'No such route' });
  });

  return router;
};
