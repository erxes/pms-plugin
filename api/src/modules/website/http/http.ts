import { PortalRequestError, verifyCustomerToken, verifyPortalRequest } from '@erxes/plugin-sdk';
import { pluginRestHandler } from '@erxes/plugin-sdk/openapi';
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
import { meRouter } from '../procedures/customer.ts';
import { websiteReservations } from '../procedures/reservations.ts';
import { websiteRestaurant } from '../procedures/restaurant.ts';
import type { Site } from '../middleware/site.ts';

export const websiteRouter = {
  ...websiteCatalog,
  holds: websiteBooking.holds,
  reservations: { ...websiteBooking.reservations, ...websiteReservations },
  /** A table's menu and the orders guests place from its QR code. */
  ...websiteRestaurant,
  /** The signed-in guest's own: `/me`, `/me/reservations/*`. */
  me: meRouter,
};

type Prefix = '/portal/v1' | '/public/v1' | '/customer';

/** No website or guest call needs more: a larger body is refused (413) before it is read. */
const MAX_BODY = 100 * 1024;

const refuse = (res: Response, status: number, code: string, message: string) => {
  res.status(status).json({ code, status, message });
};

const unauthorized = (res: Response, message: string) => refuse(res, 401, 'UNAUTHORIZED', message);

const noRoute = (_req: Request, res: Response) => {
  refuse(res, 404, 'NOT_FOUND', 'No such route');
};

const handlerOf = () =>
  pluginRestHandler(websiteRouter, {
    interceptors: [onError(logFailure)],
    plugins: [new BodyLimitPlugin({ maxBodySize: MAX_BODY })],
  });

const sites = new WeakMap<Request, Site>();

/** Whom each call is limited as (`verifyPortalRequest`'s `visitor`), per organisation. */
const visitors = new WeakMap<Request, string>();

/**
 * The portal token names the portal, and so the hotel's website; a guest's token with it must
 * be for that portal, and a browser must hold a publishable key's token from its own address.
 * Core's agent may send its guest token alone. Either way the website's API must be on.
 */
const portalCall = async (req: Request, res: Response, next: NextFunction) => {
  let call;

  try {
    call = await verifyPortalRequest(
      {
        portalToken: req.header('x-portal-token'),
        authorization: req.header('authorization'),
        origin: req.header('origin'),
        ip: req.ip,
        visitorIp: req.header('x-visitor-ip'),
      },
      { coreUrl: config.coreUrl },
    );
  } catch (error) {
    if (!(error instanceof PortalRequestError)) return next(error);

    return refuse(res, error.status, error.code, error.message);
  }

  const found = await siteOfPortal(call.orgId, call.portalId);

  if (!found) return unauthorized(res, call.key ? 'Invalid portal token' : 'Portal token required');

  sites.set(req, { ...found, customer: call.customer });
  visitors.set(req, `${found.orgId}:${call.visitor}`);
  next();
};

/** The body of a 429 on every route a website calls. */
export const TOO_MANY = {
  code: 'RATE_LIMITED',
  status: 429,
  message: 'Too many requests, try again in a minute',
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

/**
 * `perMinute` for a caller that is one visitor: a browser or app with a publishable key, by its
 * address, or a server naming the visitor it calls for in `X-Visitor-Ip`. A server that names
 * none, or core's agent, shares `shared` between everyone it calls for.
 */
const perVisitor = (shared: number, perMinute: number) =>
  limit(
    (req) => (visitors.get(req)?.includes(':ip:') ? perMinute : shared),
    (req) => visitors.get(req) ?? 'unknown',
  );

/** Per signed-in guest, on their own routes. */
const perGuest = (perMinute: number) =>
  limit(perMinute, (req) => {
    const customer = sites.get(req)?.customer;

    return customer ? `${customer.orgId}:${customer.customerId}` : 'unknown';
  });

/** One set of limits for `/portal/v1` and its old addresses. */
const limits = {
  all: perVisitor(1200, 300),
  booking: perVisitor(120, 10),
  lookup: perVisitor(60, 10),
  pay: perVisitor(60, 10),
  cancel: perVisitor(60, 10),
  /**
   * A table's QR order opens a walk-in folio and its payment a core invoice. Guests on a
   * restaurant's wifi share an address, so these allow more per visitor than a booking.
   */
  tableOrder: perVisitor(120, 20),
  orderRecovery: perVisitor(120, 20),
  orderPay: perVisitor(120, 20),
  guest: perGuest(300),
  guestChanges: perGuest(20),
};

/** The signed-in guest's limits, on `/me` and on `/customer` once it reads as `/me`. */
const guestLimits = (router: express.Router) => {
  router.use('/me', limits.guest);
  router.post(
    [
      '/me/reservations/:number/pay',
      '/me/reservations/:number/cancel',
      '/me/reservations/:number/orders',
      '/me/reservations/:number/orders/:id/cancel',
    ],
    limits.guestChanges,
  );
};

/** Runs the website's procedures at `prefix` for the site the call was checked for. */
const handle = (prefix: Prefix) => {
  const handler = handlerOf();

  return async (req: Request, res: Response, next: NextFunction) => {
    const site = sites.get(req);

    if (!site) return unauthorized(res, 'Portal token required');

    const { matched } = await handler.handle(req, res, { prefix, context: { site } });

    if (!matched) next();
  };
};

/**
 * The hotel's portal API at `prefix`: `/portal/v1`, which web and mobile apps call with a
 * publishable key's token and servers with a secret key's, and `/public/v1`, its address before
 * 2026-11-23, kept while websites move. Any page may call `/portal/v1` (CORS without cookies:
 * the token decides, `verifyPortalRequest`).
 */
export const websiteApi = (prefix: '/portal/v1' | '/public/v1') => {
  const router = express.Router();

  if (prefix === '/portal/v1') router.use(cors({ origin: true, maxAge: 600 }));
  router.use(portalCall);
  router.use(limits.all);
  router.post(['/holds', '/reservations'], limits.booking);
  router.post('/reservations/lookup', limits.lookup);
  router.post('/reservations/pay', limits.pay);
  router.post('/reservations/cancel', limits.cancel);
  router.post('/tables/:tableId/orders', limits.tableOrder);
  router.post('/tables/:tableId/orders/recover', limits.orderRecovery);
  router.post('/orders/:id/pay', limits.orderPay);
  guestLimits(router);
  router.use(handle(prefix));
  router.use(noRoute);

  return router;
};

/** The guest a customer token signs in, or null when it isn't valid. */
const customerOf = (authorization: string | undefined) =>
  verifyCustomerToken(authorization, { coreUrl: config.coreUrl }).catch(
    notVerified('A customer token'),
  );

/**
 * The guest with their token alone, for the website they signed in to. A browser is served only
 * on the web addresses core has for the website's portal; apps and servers send no origin.
 */
const signedInGuest = async (req: Request, res: Response, next: NextFunction) => {
  const customer = await customerOf(req.headers.authorization);
  const website = customer && (await signedInWebsite(customer.orgId, customer.portalId));

  if (!customer || !website) return unauthorized(res, 'Sign in again');

  const origin = req.header('origin')?.toLowerCase();

  if (origin && !website.origins.includes(origin)) {
    return refuse(res, 403, 'ORIGIN_NOT_ALLOWED', 'Call from one of the website’s web addresses');
  }

  sites.set(req, {
    orgId: customer.orgId,
    access: website.access,
    propertyId: website.propertyId,
    portalId: customer.portalId,
    customer,
  });

  // `/customer/reservations` is `/portal/v1/me/reservations`.
  const path = /^\/me(?:[/?]|$)/.test(req.url) ? req.url : `/me${req.url}`;

  req.url = path;
  req.originalUrl = `/customer${path}`;
  next();
};

/**
 * `/customer`: the `/portal/v1/me` routes at their address before 2026-11-23, with the guest's
 * token alone. Kept while apps move. CORS answers every origin, and `signedInGuest` refuses the
 * ones not the website's.
 */
export const customerApi = () => {
  const router = express.Router();

  router.use(cors({ origin: true, maxAge: 600 }));
  router.use(signedInGuest);
  guestLimits(router);
  router.use(handle('/customer'));
  router.use(noRoute);

  return router;
};
