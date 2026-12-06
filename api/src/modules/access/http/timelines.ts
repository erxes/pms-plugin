import { verifyCoreAccessCheck } from '@erxes/plugin-sdk';
import express, { type Router } from 'express';
import { config, PLUGIN } from '#/config.ts';
import { notVerified } from '#/lib/failures.ts';
import { logger } from '#/runtime/logger.ts';
import { recordAccess } from '../services/timelines.ts';

/** Answers core's question before it shows a record's timeline: may this member read it? */
export const timelinesRouter = (): Router => {
  const router = express.Router();

  router.post(
    '/timelines/access',
    express.text({ type: '*/*', limit: '16kb' }),
    async (req, res) => {
      const body = typeof req.body === 'string' ? req.body : '';

      const check = await verifyCoreAccessCheck(req.headers.authorization, body, {
        coreUrl: config.coreUrl,
        plugin: PLUGIN,
      }).catch(notVerified('A record access check'));

      if (!check) {
        res.sendStatus(401);

        return;
      }

      try {
        res.json({ allowed: await recordAccess(check) });
      } catch (error) {
        logger.error(
          { err: error, orgId: check.orgId, type: check.type },
          'record access not checked',
        );
        res.sendStatus(500);
      }
    },
  );

  return router;
};
