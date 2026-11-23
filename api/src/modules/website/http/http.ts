import { type CustomerSignIn, verifyCustomerToken, verifyPortalToken } from '@erxes/plugin-sdk';
import { OpenAPIHandler } from '@orpc/openapi/node';
import { onError } from '@orpc/server';
import { BodyLimitPlugin } from '@orpc/server/node';
import cors from 'cors';
import express, { type NextFunction, type Request, type Response } from 'express';
import { rateLimit } from 'express-rate-limit';
import { config } from '#/config.ts';
import { logFailure, notVerified } from '#/lib/failures.ts';
import { siteOfPortal } from '../services/sites.ts';
import { signedInWebsite } from '../services/corePortal.ts';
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

/** The guest a customer token signs in, or null when it isn't valid. */
const customerOf = (authorization: string | undefined) =>
  verifyCustomerToken(authorization, { coreUrl: config.coreUrl }).catch(
    notVerified('A customer token'),
  );

/** The portal core gave a portal token for, or null when it isn't valid. */
const portalOf = (token: string) =>
  verifyPortalToken(token, { coreUrl: config.coreUrl }).catch(notVerified('A portal token'));

const sites = new WeakMap<Request, Site>();

/**
 * With no portal token, a guest's token core issued (core's agents send one) stands for the
 * hotel's website the guest signed in to. A wrong token costs no database read.
 */
const guestSite = async (req: Request, res: Response, next: NextFunction) => {
  const { authorization } = req.headers;
  const customer = authorization ? await customerOf(authorization) : null;
  const found = customer ? await siteOfPortal(customer.orgId, customer.portalId) : null;

  if (!customer || !found) {
    return unauthorized(res, 'Portal token required');
  }

  sites.set(req, { ...found, customer });
  next();
};

/** The website's server, with a token core gave for its portal's customer key. */
const portalSite = async (req: Request, res: Response, next: NextFunction) => {
  const token = req.header('x-portal-token');

  if (!token) return guestSite(req, res, next);

  const portal = await portalOf(token);
  const found = portal ? await siteOfPortal(portal.orgId, portal.portalId) : null;

  if (!found) return unauthorized(res, 'Invalid portal token');

  const { authorization } = req.headers;
  const signedIn = authorization ? await customerOf(authorization) : null;

  // A guest who signed in to this portal, not to another hotel's or another plugin's.
  const customer =
    signedIn?.orgId === found.orgId && signedIn.portalId === found.portalId ? signedIn : null;

  if (authorization && !customer) return unauthorized(res, 'Sign in again');

  sites.set(req, { ...found, customer });
  next();
};

const TOO_MANY = {
  code: 'RATE_LIMITED',
  status: 429,
  message: 'Too many requests, try again in a minute',
};

/**
 * The visitor a website says it is calling for (`x-visitor-id`): any id it keeps per visitor.
 * A call with a guest's token and no portal token is that guest's.
 */
const visitorOf = (req: Request) => {
  const guest = req.header('x-portal-token') ? null : sites.get(req)?.customer;

  if (guest) return `customer:${guest.customerId}`;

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

/** `/public/v1`: what a hotel's website calls with its portal token, server to server. */
export const websiteApi = () => {
  const router = express.Router();

  const handler = new OpenAPIHandler(websiteRouter, {
    interceptors: [onError(logFailure)],
    plugins: [new BodyLimitPlugin({ maxBodySize: MAX_BODY })],
  });

  router.use(portalSite);
  router.use(perSite(1200));
  router.post(['/holds', '/reservations'], perVisitor(120, 10));
  router.post('/reservations/lookup', perVisitor(60, 10));
  router.post('/reservations/pay', perVisitor(60, 10));
  router.post('/reservations/cancel', perVisitor(60, 10));
  router.use(async (req, res, next) => {
    const site = sites.get(req);

    if (!site) return unauthorized(res, 'Portal token required');

    const { matched } = await handler.handle(req, res, { prefix: PREFIX, context: { site } });

    if (!matched) next();
  });
  router.use(noRoute);

  return router;
};

/** A signed-in guest and the web addresses of the website they signed in to. */
interface Guest {
  customer: CustomerSignIn;
  propertyId: string;
  origins: string[];
}

const guests = new WeakMap<Request, Guest>();

const signedInGuest = async (req: Request, res: Response, next: NextFunction) => {
  const customer = await customerOf(req.headers.authorization);
  const website = customer && (await signedInWebsite(customer.orgId, customer.portalId));

  if (!customer || !website) return unauthorized(res, 'Sign in again');

  guests.set(req, { customer, ...website });
  next();
};

/** A browser is served only on the website's own web addresses; apps and servers send no origin. */
const fromWebsite = (req: Request, res: Response, next: NextFunction) => {
  const origin = req.header('origin')?.toLowerCase();

  if (origin && !guests.get(req)?.origins.includes(origin)) {
    res.status(403).json({
      code: 'ORIGIN_NOT_ALLOWED',
      status: 403,
      message: 'Call from one of the website’s web addresses',
    });

    return;
  }

  next();
};

const perGuest = (perMinute: number) =>
  limit(perMinute, (req) => {
    const customer = guests.get(req)?.customer;

    return customer ? `${customer.orgId}:${customer.customerId}` : 'unknown';
  });

/** `/customer`: a guest signed in through core, from the hotel's own app or site. */
export const customerApi = () => {
  const router = express.Router();

  const handler = new OpenAPIHandler(customerRouter, {
    interceptors: [onError(logFailure)],
    plugins: [new BodyLimitPlugin({ maxBodySize: MAX_BODY })],
  });

  // Each property's website has its own web addresses, known only once the token names
  // it: CORS answers every origin, and `fromWebsite` refuses the ones not the website's.
  router.use(cors({ origin: true, maxAge: 600 }));
  router.use(signedInGuest);
  router.use(fromWebsite);
  router.use(perGuest(300));
  router.post(['/reservations/:number/pay', '/reservations/:number/cancel'], perGuest(20));
  router.post(
    ['/reservations/:number/orders', '/reservations/:number/orders/:id/cancel'],
    perGuest(20),
  );
  router.use(async (req, res, next) => {
    const guest = guests.get(req);

    if (!guest) return unauthorized(res, 'Sign in again');

    const { customer, propertyId } = guest;

    const { matched } = await handler.handle(req, res, {
      prefix: CUSTOMER_PREFIX,
      context: { customer, propertyId },
    });

    if (!matched) next();
  });
  router.use(noRoute);

  return router;
};
