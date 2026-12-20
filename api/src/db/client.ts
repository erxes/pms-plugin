import { DrizzleQueryError, sql, TransactionRollbackError } from 'drizzle-orm';
import { drizzle } from 'drizzle-orm/node-postgres';
import { DatabaseError, Pool } from 'pg';
import { config, PLUGIN } from '#/config.ts';
import { logger } from '#/runtime/logger.ts';
import { currentActor } from './actor.ts';

/**
 * A request waits 5 s for a connection and a statement runs 30 s at most, so a flood or a slow
 * query fails those calls instead of holding every other one; a transaction left idle is ended.
 */
export const pool = new Pool({
  connectionString: config.dataUrl,
  application_name: PLUGIN,
  connectionTimeoutMillis: 5000,
  statement_timeout: 30_000,
  idle_in_transaction_session_timeout: 60_000,
});

// An idle connection that breaks (Postgres restarted, a failover) is dropped and replaced. Without
// a listener, its error would end the process.
pool.on('error', (error) => {
  logger.error({ err: error }, 'idle database connection failed');
});

export const db = drizzle({ client: pool, casing: 'snake_case' });

export type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** The unique index a failed write hit (Postgres 23505), or undefined for any other error. */
export const uniqueViolation = (error: unknown) => {
  const cause = error instanceof DrizzleQueryError ? error.cause : error;

  return cause instanceof DatabaseError && cause.code === '23505' ? cause.constraint : undefined;
};

/**
 * Makes the transactions that carry one idempotency key take turns, so the second finds what
 * the first made. Take it before any row lock.
 */
export const lockKey = (tx: Tx, orgId: string, key: string) =>
  tx.execute(sql`select pg_advisory_xact_lock(hashtextextended(${`${orgId}:${key}`}, 0))`);

/**
 * Runs `fn` in a transaction scoped to one organisation. Row-level security
 * shows and accepts only that organisation's rows, so queries carry no org
 * filter, and every query that touches a table goes through here. It also names
 * the actor (`asActor`), whom the audit log's triggers record beside each change.
 */
export const withOrg = <T>(orgId: string, fn: (tx: Tx) => Promise<T>) =>
  db.transaction(async (tx) => {
    const actor = currentActor();

    await tx.execute(sql`
      select set_config('app.org_id', ${orgId}, true),
        set_config('app.actor', ${actor?.userId ?? ''}, true),
        set_config('app.source', ${actor?.source ?? ''}, true)
    `);

    return fn(tx);
  });

/**
 * Runs `fn` in a savepoint and rolls it back, so a change can be tried for what it would do and
 * leave nothing behind. Returns what `fn` returned.
 */
export const rolledBack = async <T>(tx: Tx, fn: (inner: Tx) => Promise<T>) => {
  const outcome = Promise.withResolvers<T>();

  try {
    await tx.transaction(async (inner) => {
      outcome.resolve(await fn(inner));
      inner.rollback();
    });
  } catch (error) {
    if (!(error instanceof TransactionRollbackError)) throw error;
  }

  return outcome.promise;
};
