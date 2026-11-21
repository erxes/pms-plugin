import { type CustomerSignIn, verifyCustomerToken } from '@erxes/plugin-sdk';
import { OpenAPIHandler } from '@orpc/openapi/node';
import { onError } from '@orpc/server';
import { BodyLimitPlugin } from '@orpc/server/node';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { config, PLUGIN } from '#/config.ts';
import { logFailure, notVerified } from '#/lib/failures.ts';
import { siteOfKey } from '../services/keys.ts';
import { websiteBooking } from '../procedures/booking.ts';
import { websiteCatalog } from '../procedures/catalog.ts';
import { customerRouter } from '../procedures/customer.ts';
import { websiteReservations } from '../procedures/reservations.ts';
import type { Site } from '../middleware/site.ts';

export const websiteRouter = {
  ...websiteCatalog,
  holds: websiteBooking.holds,
  reservations: { ...websiteBooking.reservations, ...websiteReservations },
};

const PREFIX = '/public/v1';
const CUSTOMER_PREFIX = '/customer';

/** No website or guest call needs more: a larger body is refused (413) before it is read. */
const MAX_BODY = 100 * 1024;

const unauthorized = (res: Response, message: string) => {
  res.status(401).json({ code: 'UNAUTHORIZED', status: 401, message });
};

const noRoute = (_req: Request, res: Response) => {
  res.status(404).json({ code: 'NOT_FOUND', status: 404, message: 'No such route' });
};

/**
 * The guest a customer token signs in: one core issued for this plugin's own app (the hotel's
 * site), not for another plugin's, and, when given, for `orgId`.
 */
const customerOf = async (authorization: string | undefined, orgId?: string) => {
  const customer: CustomerSignIn | null = await verifyCustomerToken(authorization, {
    coreUrl: config.coreUrl,
  }).catch(notVerified('A customer token'));

  const ours = customer?.clientId === PLUGIN && (!orgId || customer.orgId === orgId);

  return customer && ours ? customer : null;
};

const sites = new WeakMap<Request, Site>();

const websiteKey = async (req: Request, res: Response, next: NextFunction) => {
  const key = req.header('x-api-key');
  const found = key ? await siteOfKey(key, req.ip ?? 'unknown') : null;

  if (found === 'flooding') {
    res.status(429).json(TOO_MANY);

    return;
  }

  if (!found) return unauthorized(res, key ? 'Invalid API key' : 'API key required');

  const { authorization } = req.headers;
  const customer = authorization ? await customerOf(authorization, found.orgId) : null;

  if (authorization && !customer) return unauthorized(res, 'Sign in again');

  sites.set(req, { ...found, customer });
  next();
};

const TOO_MANY = {
  code: 'RATE_LIMITED',
  status: 429,
  message: 'Too many requests, try again in a minute',
};

/** The visitor a website says it is calling for (`x-visitor-id`): any id it keeps per visitor. */
const visitorOf = (req: Request) => {
  const visitor = req.header('x-visitor-id');

  return visitor && /^[\w.:-]{1,64}$/.test(visitor) ? visitor : null;
};

const limit = (perMinute: number | ((req: Request) => number), keyOf: (req: Request) => string) =>
  rateLimit({
    windowMs: 60_000,
    limit: perMinute,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    keyGenerator: keyOf,
    validate: { keyGeneratorIpFallback: false },
    message: TOO_MANY,
  });

const perSite = (perMinute: number) =>
  limit(perMinute, (req) => sites.get(req)?.orgId ?? 'unknown');

/**
 * A limit of its own for one kind of call. A website that names its visitors is counted per
 * visitor, so one of them cannot use up what the hotel's other guests need; one that does
 * not shares `perMinute` between everyone.
 */
const perVisitor = (perMinute: number, eachVisitor: number) =>
  limit(
    (req) => (visitorOf(req) ? eachVisitor : perMinute),
    (req) => `${sites.get(req)?.orgId ?? 'unknown'}:${visitorOf(req) ?? ''}`,
  );

/** `/public/v1`: what a hotel's website calls with its API key, server to server. */
export const websiteApi = () => {
  const router = express.Router();

  const handler = new OpenAPIHandler(websiteRouter, {
    interceptors: [onError(logFailure)],
    plugins: [new BodyLimitPlugin({ maxBodySize: MAX_BODY })],
  });

  router.use(websiteKey);
  router.use(perSite(1200));
  router.post(['/holds', '/reservations'], perVisitor(120, 10));
  router.post('/reservations/lookup', perVisitor(60, 10));
  router.post('/reservations/pay', perVisitor(60, 10));
  router.post('/reservations/cancel', perVisitor(60, 10));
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

  const handler = new OpenAPIHandler(customerRouter, {
    interceptors: [onError(logFailure)],
    plugins: [new BodyLimitPlugin({ maxBodySize: MAX_BODY })],
  });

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
