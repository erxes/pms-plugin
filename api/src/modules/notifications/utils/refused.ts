import { ORPCError } from '@orpc/server';
import { logger } from '#/runtime/logger.ts';

export const refusedIsDone = (orgId: string, kind: string, send: () => Promise<number>) =>
  send().catch((error: unknown) => {
    if (!(error instanceof ORPCError) || error.status !== 400) throw error;

    logger.warn({ err: error, orgId, kind }, 'core refused the notification');

    return 0;
  });
