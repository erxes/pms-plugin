import { CoreTokenError } from '@erxes/plugin-sdk';
import { pluginRestHandler } from '@erxes/plugin-sdk/openapi';
import { onError, ORPCError, os } from '@orpc/server';
import { BodyLimitPlugin } from '@orpc/server/node';
import express, { type Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { logFailure } from '#/lib/failures.ts';
import { TOO_MANY } from '#/modules/website/http/http.ts';
import { logger } from '#/runtime/logger.ts';
import { MtoError, mtoCalls } from '../services/client.ts';
import { mtoUrlOf, trustedMto } from '../services/code.ts';
import { connectMto } from '../services/connect.ts';
import { readLink } from '../services/link.ts';
import { savedCode } from '../services/sync.ts';

/** Where MTO calls the plugin (`docs/network.md` in the MTO plugin, "Provisioning"). */
export const MTO_IN_PATH = '/api/mto-in/v1';

/** Who the link records as making it when MTO provisions it. */
const PROVISIONER = 'mto:provision';

const PROVISION_ERRORS = {
  INVALID_CODE: { status: 401, message: 'MTO does not know this code' },
  UNTRUSTED_MTO: { status: 403, message: 'This PMS does not send to that MTO address' },
  WRONG_ORGANIZATION: { status: 403, message: 'The code is for another organisation' },
  ALREADY_LINKED: { status: 409, message: 'The organisation is linked to another MTO code' },
  NOT_READY: {
    status: 409,
    message: 'PMS is not installed here yet, or its secrets:write scope is not granted',
  },
  MTO_UNREACHABLE: { status: 502, message: 'MTO did not answer' },
};

const NOT_READY_CODES = new Set(['SCOPE_REQUIRED', 'NOT_INSTALLED']);

/** Core refusing the plugin for the organisation, directly or under `passCoreError`'s 503. */
const notReady = (error: unknown): boolean =>
  (error instanceof CoreTokenError && error.status < 500) ||
  (error instanceof ORPCError &&
    (NOT_READY_CODES.has(String(error.code)) || notReady(error.cause)));

/** The code the organisation is linked with now; null without a link. */
const linkedCode = async (orgId: string) => {
  const link = await withOrg(orgId, readLink);

  return link ? savedCode(orgId, link.secretId) : null;
};

/**
 * `POST /api/mto-in/v1/provision`: a workspace MTO made on erxes.io for a member. Accepted only
 * for an MTO `MTO_URLS` lists, whose status for the code expects this organisation, while the
 * organisation is linked with no other code; then it connects as a member pasting the code would.
 */
const provision = os
  .route({ method: 'POST', path: '/provision', successStatus: 202 })
  .errors(PROVISION_ERRORS)
  .input(
    z.object({
      orgId: z.string().trim().min(1).max(100),
      code: z.string().trim().min(1).max(4000),
      member: z.object({ name: z.string().trim().max(200).default('') }).optional(),
    }),
  )
  .output(z.object({ accepted: z.literal(true) }))
  .handler(async ({ input: { orgId, code, member }, errors }) => {
    const url = mtoUrlOf(code);

    if (!url) throw errors.INVALID_CODE();

    if (!trustedMto(url)) throw errors.UNTRUSTED_MTO();

    try {
      const status = await mtoCalls.status(code);

      if (status.expectedOrgId !== orgId) throw errors.WRONG_ORGANIZATION();

      const linked = await linkedCode(orgId);

      if (linked && linked !== code) throw errors.ALREADY_LINKED();

      await connectMto(orgId, PROVISIONER, code, member?.name);
    } catch (error) {
      if (notReady(error)) throw errors.NOT_READY();

      if (!(error instanceof MtoError)) throw error;

      if (error.code === 'INVALID_CODE') throw errors.INVALID_CODE();

      if (error.code === 'WRONG_ORGANIZATION') throw errors.WRONG_ORGANIZATION();

      logger.warn({ err: error, orgId }, 'MTO provisioning failed');

      throw errors.MTO_UNREACHABLE({ message: error.message });
    }

    return { accepted: true as const };
  });

/** `/api/mto-in/v1`: what MTO calls on the plugin, checked by MTO itself; 30 calls a minute per address. */
export const mtoInApi = (): Router => {
  const router = express.Router();

  const handler = pluginRestHandler(
    { provision },
    {
      interceptors: [onError(logFailure)],
      plugins: [new BodyLimitPlugin({ maxBodySize: 16 * 1024 })],
    },
  );

  router.post(
    '/provision',
    rateLimit({
      windowMs: 60_000,
      limit: 30,
      standardHeaders: 'draft-8',
      legacyHeaders: false,
      keyGenerator: (req) => `provision:${req.ip ?? 'unknown'}`,
      validate: { keyGeneratorIpFallback: false },
      message: TOO_MANY,
    }),
    async (req, res, next) => {
      const { matched } = await handler.handle(req, res, { prefix: MTO_IN_PATH, context: {} });

      if (!matched) next();
    },
  );

  return router;
};
