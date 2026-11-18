import { type CustomerSignIn, verifyCustomerToken } from '@erxes/plugin-sdk';
import { OpenAPIHandler } from '@orpc/openapi/node';
import { onError, ORPCError } from '@orpc/server';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { config } from '#/config.ts';
import { withOrg } from '#/db/client.ts';
import { websiteAccess } from '#/db/schema/website.ts';
import { logger } from '#/logger.ts';
import { keyMatches, orgOfKey } from './access.ts';
import { websiteBooking } from './booking.ts';
import { websiteCatalog } from './catalog.ts';
import { customerRouter } from './customer.ts';
import { websiteReservations } from './reservations.ts';
import type { Site } from './site.ts';

export const websiteRouter = {
  ...websiteCatalog,
  holds: websiteBooking.holds,
  reservations: { ...websiteBooking.reservations, ...websiteReservations },
};

const PREFIX = '/public/v1';
const CUSTOMER_PREFIX = '/customer';

const logFailure = (error: unknown) => {
  if (!(error instanceof ORPCError) || error.status >= 500) logger.error(error);
};

const unauthorized = (res: Response, message: string) => {
  res.status(401).json({ code: 'UNAUTHORIZED', status: 401, message });
};

const noRoute = (_req: Request, res: Response) => {
  res.status(404).json({ code: 'NOT_FOUND', status: 404, message: 'No such route' });
};

const siteOf = async (key: string): Promise<Omit<Site, 'customer'> | null> => {
  const orgId = orgOfKey(key);

  if (!orgId) return null;

  const [row] = await withOrg(orgId, (tx) => tx.select().from(websiteAccess));

  return row?.enabled && keyMatches(key, row.keyHash)
    ? { orgId, access: row.access, propertyIds: row.propertyIds }
    : null;
};

/** The guest a customer token core issued signs in, if valid and, when given, for `orgId`. */
const customerOf = async (authorization: string | undefined, orgId?: string) => {
  const customer: CustomerSignIn | null = await verifyCustomerToken(authorization, {
    coreUrl: config.coreUrl,
  }).catch(() => null);

  return customer && (!orgId || customer.orgId === orgId) ? customer : null;
};

const sites = new WeakMap<Request, Site>();

const websiteKey = async (req: Request, res: Response, next: NextFunction) => {
  const key = req.header('x-api-key');
  const found = key ? await siteOf(key) : null;

  if (!found) return unauthorized(res, key ? 'Invalid API key' : 'API key required');

  const { authorization } = req.headers;
  const customer = authorization ? await customerOf(authorization, found.orgId) : null;

  if (authorization && !customer) return unauthorized(res, 'Sign in again');

  sites.set(req, { ...found, customer });
  next();
};

const limit = (perMinute: number, keyOf: (req: Request) => string) =>
  rateLimit({
    windowMs: 60_000,
    limit: perMinute,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: keyOf,
    validate: { keyGeneratorIpFallback: false },
    message: {
      code: 'RATE_LIMITED',
      status: 429,
      message: 'Too many requests, try again in a minute',
    },
  });

const perSite = (perMinute: number) =>
  limit(perMinute, (req) => sites.get(req)?.orgId ?? 'unknown');

/** `/public/v1`: what a hotel's website calls with its API key, server to server. */
export const websiteApi = () => {
  const router = express.Router();
  const handler = new OpenAPIHandler(websiteRouter, { interceptors: [onError(logFailure)] });

  router.use(websiteKey);
  router.use(perSite(1200));
  router.post(['/holds', '/reservations'], perSite(120));
  router.post(['/reservations/lookup', '/reservations/pay', '/reservations/cancel'], perSite(60));
  router.use(async (req, res, next) => {
    const site = sites.get(req);

    if (!site) return unauthorized(res, 'API key required');

    const { matched } = await handler.handle(req, res, { prefix: PREFIX, context: { site } });

    if (!matched) next();
  });
  router.use(noRoute);

  return router;
};

/** An origin pattern such as `https://{subdomain}.hotel.example.com`. */
const originPattern = (origin: string) =>
  new RegExp(
    `^${origin.replaceAll(/[.*+?^$()|[\]\\]/g, String.raw`\$&`).replaceAll('{subdomain}', '[a-z0-9-]+')}$`,
  );

const guests = new WeakMap<Request, CustomerSignIn>();

const signedInGuest = async (req: Request, res: Response, next: NextFunction) => {
  const customer = await customerOf(req.headers.authorization);

  if (!customer) return unauthorized(res, 'Sign in again');

  guests.set(req, customer);
  next();
};

const perGuest = (perMinute: number) =>
  limit(perMinute, (req) => {
    const customer = guests.get(req);

    return customer ? `${customer.orgId}:${customer.customerId}` : 'unknown';
  });

/** `/customer`: a guest signed in through core, from the hotel's own app or site. */
export const customerApi = () => {
  const router = express.Router();
  const handler = new OpenAPIHandler(customerRouter, { interceptors: [onError(logFailure)] });

  router.use(cors({ origin: config.customerAppOrigins.map(originPattern), maxAge: 600 }));
  router.use(signedInGuest);
  router.use(perGuest(300));
  router.post(['/reservations/:number/pay', '/reservations/:number/cancel'], perGuest(20));
  router.post(
    ['/reservations/:number/orders', '/reservations/:number/orders/:id/cancel'],
    perGuest(20),
  );
  router.use(async (req, res, next) => {
    const customer = guests.get(req);

    if (!customer) return unauthorized(res, 'Sign in again');

    const { matched } = await handler.handle(req, res, {
      prefix: CUSTOMER_PREFIX,
      context: { customer },
    });

    if (!matched) next();
  });
  router.use(noRoute);

  return router;
};
