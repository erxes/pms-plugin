import { ORPCError } from '@orpc/server';
import { DrizzleQueryError } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import { DatabaseError } from 'pg';
import { logger } from '#/runtime/logger.ts';

/**
 * A failed query without its parameters: they are what guests typed (emails, phones, document
 * numbers), and Postgres's `detail` repeats them. The query text and the error's code say enough.
 */
const queryFailure = (error: DrizzleQueryError) => {
  const { cause } = error;

  return cause instanceof DatabaseError
    ? {
        query: error.query,
        code: cause.code,
        reason: cause.message,
        constraint: cause.constraint,
        table: cause.table,
      }
    : { query: error.query, reason: cause instanceof Error ? cause.message : String(cause) };
};

/** Logs what went wrong on our side; a refusal the caller caused (4xx) is not a fault. */
export const logFailure = (error: unknown) => {
  if (error instanceof ORPCError && error.status < 500) return;

  const cause = error instanceof ORPCError ? error.cause : error;

  if (cause instanceof DrizzleQueryError) {
    logger.error(queryFailure(cause), 'a database query failed');

    return;
  }

  logger.error({ err: error }, 'a request failed');
};

/** A token or key that did not verify: said once in the log, so an unreachable core shows. */
export const notVerified = (what: string) => (error: unknown) => {
  logger.warn({ err: error }, `${what} did not verify`);

  return null;
};

/** Anything a route let through: logged, and answered in the shape every other error has. */
export const lastResort = (error: unknown, _req: Request, res: Response, next: NextFunction) => {
  logFailure(error);

  if (res.headersSent) {
    next(error);

    return;
  }

  res.status(500).json({
    code: 'INTERNAL_SERVER_ERROR',
    status: 500,
    message: 'Something went wrong on our side',
  });
};
