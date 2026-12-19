import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import type { RecordKind } from '#/lib/records.ts';
import { fail } from './errors.ts';

/**
 * For `.catch()` on a core call. Core's `NOT_FOUND` becomes the plugin's, naming `record`;
 * its other refusals (4xx) go on with their status, code and data, and only core not
 * answering becomes 503 `SERVICE_UNAVAILABLE` (`passCoreError`).
 */
export const fromCore =
  (what: string, record: RecordKind) =>
  (error: unknown): never => {
    if (error instanceof ORPCError && error.code === 'NOT_FOUND') {
      throw fail('NOT_FOUND', `No such ${record.replaceAll('_', ' ')} in erxes`, { record });
    }

    return passCoreError(what)(error);
  };

/** Core turned the request down: a 4xx, but not a timeout (408) or a rate limit (429), which pass on a retry. */
export const refusedByCore = (error: unknown): error is ORPCError<string, unknown> =>
  error instanceof ORPCError &&
  error.status >= 400 &&
  error.status < 500 &&
  error.status !== 408 &&
  error.status !== 429;
