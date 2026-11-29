import { enqueueJob } from '@erxes/plugin-sdk';
import { safeEqual, sha256 } from '@erxes/plugin-sdk/integrations';
import { and, eq } from 'drizzle-orm';
import express, { type NextFunction, type Request, type Response, type Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { CHANNEL_BOOKING_JOB } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { CHANNEL_ADAPTERS, channelAccounts, channelConnections } from '#/db/schema/channels.ts';
import { Id } from '#/lib/validation.ts';
import { TOO_MANY } from '#/modules/website/http/http.ts';
import { logger } from '#/runtime/logger.ts';
import { type Inbound, SECRET_HEADER } from '../adapter.ts';
import { ADAPTERS } from '../adapters.ts';
import { logMessage } from '../services/messages.ts';

const Params = z.object({ adapter: z.enum(CHANNEL_ADAPTERS), orgId: Id, connectionId: Id });

type Hook = z.infer<typeof Params>;

/** Calls a minute one connection may make. Past it a call is refused, and the next pull takes it. */
const PER_MINUTE = 600;

interface Refusal {
  code: string;
  status: number;
  message: string;
}

const refuse = (res: Response, refusal: Refusal) => {
  res.status(refusal.status).json(refusal);
};

/** The connection a webhook names, with the hash of the secret it must send. */
const hookOf = async (tx: Tx, hook: Hook) => {
  const [row] = await tx
    .select({
      externalId: channelConnections.externalId,
      tokenHash: channelConnections.inboundTokenHash,
    })
    .from(channelConnections)
    .innerJoin(channelAccounts, eq(channelAccounts.id, channelConnections.accountId))
    .where(
      and(eq(channelConnections.id, hook.connectionId), eq(channelAccounts.adapter, hook.adapter)),
    );

  return row ?? null;
};

/** Queues the job that takes the revision a booking event names; logs any other event. */
const take = async (tx: Tx, hook: Hook, inbound: Inbound) => {
  if (inbound.kind === 'notice') {
    await logMessage(tx, hook.orgId, hook.connectionId, {
      direction: 'in',
      kind: 'webhook',
      result: 'warning',
      summary: `The channel manager sent ${inbound.event}`,
      error: inbound.text,
    });

    return;
  }

  await enqueueJob(tx, {
    orgId: hook.orgId,
    name: CHANNEL_BOOKING_JOB,
    payload: { connectionId: hook.connectionId, revisionId: inbound.revisionId },
    dedupeKey: `${CHANNEL_BOOKING_JOB}:${hook.connectionId}:${inbound.revisionId}`,
  });
  await logMessage(tx, hook.orgId, hook.connectionId, {
    direction: 'in',
    kind: 'webhook',
    result: 'ok',
    summary: `Booking revision ${inbound.revisionId} received`,
  });
};

/**
 * One event from a channel manager. A 4xx tells it not to send the event again: the URL, the
 * secret or the body is wrong. A 5xx, PMS's own fault, makes it try again.
 */
const receive = async (req: Request, res: Response) => {
  const params = Params.safeParse(req.params);

  if (!params.success) {
    refuse(res, { code: 'NOT_FOUND', status: 404, message: 'No such webhook' });

    return;
  }

  const hook = params.data;
  const secret = req.get(SECRET_HEADER) ?? '';
  const found = await withOrg(hook.orgId, (tx) => hookOf(tx, hook));

  if (!found || !secret || !safeEqual(sha256(secret), found.tokenHash)) {
    logger.warn({ orgId: hook.orgId, connectionId: hook.connectionId }, 'Channel webhook refused');
    refuse(res, { code: 'UNAUTHORIZED', status: 401, message: 'The webhook secret is wrong' });

    return;
  }

  const inbound = ADAPTERS[hook.adapter].inbound(req.body);

  if (!inbound || (inbound.externalPropertyId ?? found.externalId) !== found.externalId) {
    refuse(res, { code: 'BAD_REQUEST', status: 400, message: 'Not an event for this property' });

    return;
  }

  await withOrg(hook.orgId, (tx) => take(tx, hook, inbound));
  res.sendStatus(200);
};

const BodyError = z.object({ status: z.int().min(400).max(499) });

/** A body that is not JSON or is too large is the sender's fault, so it is not a 5xx. */
const badBody = (error: unknown, _req: Request, res: Response, next: NextFunction) => {
  const parsed = BodyError.safeParse(error);

  if (!parsed.success) {
    next(error);

    return;
  }

  refuse(res, {
    code: 'BAD_REQUEST',
    status: parsed.data.status,
    message: 'The body is not JSON, or is too large',
  });
};

/** Webhooks from channel managers, at the URL each connection subscribed with (`hookUrl`). */
export const channelsRouter = (): Router => {
  const router = express.Router();

  router.post(
    '/:adapter/:orgId/:connectionId',
    rateLimit({
      windowMs: 60_000,
      limit: PER_MINUTE,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      keyGenerator: (req) => Params.safeParse(req.params).data?.connectionId ?? 'unknown',
      validate: { keyGeneratorIpFallback: false },
      message: TOO_MANY,
    }),
    express.json({ limit: '1mb' }),
    receive,
  );
  router.use(badBody);

  return router;
};
