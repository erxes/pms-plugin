import { type CustomerSignIn, verifyCustomerToken } from '@erxes/plugin-sdk';
import { OpenAPIHandler } from '@orpc/openapi/node';
import { onError, ORPCError } from '@orpc/server';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { config } from '#/config.ts';
import { withOrg } from '#/db/client.ts';
import { websiteAccess } from '#/db/schema/website.ts';
import { logger } from '#/logger.ts';
import { keyMatches, orgOfKey } from './access.ts';
import { addressOf, type Limit, posted, rateLimited } from './limits.ts';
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

const everyone = () => 'all';

/** Per site, and per address so one client can't spend the site's minute. */
const WEBSITE_LIMITS: Limit[] = [
  { name: 'site', perMinute: 1200, client: everyone },
  { name: 'address', perMinute: 600, client: addressOf },
  { name: 'book', perMinute: 120, client: everyone, when: posted('/holds', '/reservations') },
  {
    name: 'manage',
    perMinute: 60,
    client: everyone,
    when: posted('/reservations/lookup', '/reservations/pay', '/reservations/cancel'),
  },
];

/** `/public/v1`: what a hotel's website calls with its API key, server to server. */
export const websiteApi = () => {
  const router = express.Router();
  const handler = new OpenAPIHandler(websiteRouter, { interceptors: [onError(logFailure)] });

  router.use(websiteKey);
  router.use(rateLimited((req) => sites.get(req)?.orgId, WEBSITE_LIMITS));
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

/** Per guest, and per address so one browser can't spray signed-in calls. */
const GUEST_LIMITS: Limit[] = [
  {
    name: 'guest',
    perMinute: 300,
    client: (req) => guests.get(req)?.customerId ?? 'unknown',
  },
  { name: 'address', perMinute: 600, client: addressOf },
  {
    name: 'change',
    perMinute: 20,
    client: (req) => guests.get(req)?.customerId ?? 'unknown',
    when: posted(/^\/reservations\/[^/]+\/(pay|cancel)$/),
  },
];

/** `/customer`: a guest signed in through core, from the hotel's own app or site. */
export const customerApi = () => {
  const router = express.Router();
  const handler = new OpenAPIHandler(customerRouter, { interceptors: [onError(logFailure)] });

  router.use(cors({ origin: config.customerAppOrigins.map(originPattern), maxAge: 600 }));
  router.use(signedInGuest);
  router.use(rateLimited((req) => guests.get(req)?.orgId, GUEST_LIMITS));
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
