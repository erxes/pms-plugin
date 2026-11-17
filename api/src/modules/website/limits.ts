import { lte, sql } from 'drizzle-orm';
import type { NextFunction, Request, Response } from 'express';
import { withOrg } from '#/db/client.ts';
import { rateLimits } from '#/db/schema/website.ts';

const WINDOW_SECONDS = 60;

/** How many calls a minute one client of an organisation may make. */
export interface Limit {
  name: string;
  perMinute: number;
  /** Who is counted: the site, a guest or the address calling. */
  client: (req: Request) => string;
  /** Counts only the calls it matches; every call when absent. */
  when?: (req: Request) => boolean;
}

/** The caller's address: the peer, or the client a trusted proxy names (`trust proxy`). */
export const addressOf = (req: Request) => req.ip ?? req.socket.remoteAddress ?? 'unknown';

/** Matches POSTs to one of `paths`, relative to the router. */
export const posted =
  (...paths: (string | RegExp)[]) =>
  (req: Request) =>
    req.method === 'POST' &&
    paths.some((path) => (typeof path === 'string' ? req.path === path : path.test(req.path)));

/** One more call on each key, in a fresh window once the last has passed. */
const count = (orgId: string, keys: string[]) =>
  withOrg(orgId, (tx) =>
    tx
      .insert(rateLimits)
      .values(
        keys.map((key) => ({
          orgId,
          key,
          hits: 1,
          resetsAt: sql`now() + make_interval(secs => ${WINDOW_SECONDS})`,
        })),
      )
      .onConflictDoUpdate({
        target: [rateLimits.orgId, rateLimits.key],
        set: {
          hits: sql`case when ${rateLimits.resetsAt} <= now() then 1 else ${rateLimits.hits} + 1 end`,
          resetsAt: sql`case when ${rateLimits.resetsAt} <= now() then excluded.resets_at else ${rateLimits.resetsAt} end`,
        },
      })
      .returning({
        key: rateLimits.key,
        hits: rateLimits.hits,
        secondsLeft: sql<number>`greatest(ceil(extract(epoch from ${rateLimits.resetsAt} - now())), 1)::int`,
      }),
  );

/**
 * Counts the call against each limit that matches it, in Postgres so every replica shares one
 * count, and answers 429 once any is spent. `orgOf` is the organisation an earlier step signed in.
 */
export const rateLimited =
  (orgOf: (req: Request) => string | undefined, limits: Limit[]) =>
  async (req: Request, res: Response, next: NextFunction) => {
    const orgId = orgOf(req);
    const due = limits.filter((limit) => !limit.when || limit.when(req));

    if (!orgId || !due.length) return next();

    const byKey = new Map(due.map((limit) => [`${limit.name}:${limit.client(req)}`, limit]));

    // Sorted, so two calls that lock the same rows lock them in one order.
    const counted = await count(orgId, [...byKey.keys()].toSorted());

    const left = counted.flatMap(({ key, hits, secondsLeft }) => {
      const limit = byKey.get(key);

      return limit ? [{ limit, remaining: limit.perMinute - hits, secondsLeft }] : [];
    });

    const [tightest] = left.toSorted((a, b) => a.remaining - b.remaining);

    if (!tightest) return next();

    const { limit, remaining, secondsLeft } = tightest;

    res.set('RateLimit-Policy', `"${limit.name}";q=${limit.perMinute};w=${WINDOW_SECONDS}`);
    res.set('RateLimit', `"${limit.name}";r=${Math.max(remaining, 0)};t=${secondsLeft}`);

    if (remaining >= 0) return next();

    res.set('Retry-After', String(secondsLeft));
    res.status(429).json({
      code: 'RATE_LIMITED',
      status: 429,
      message: `Too many requests, try again in ${secondsLeft} seconds`,
    });
  };

/** Drops the organisation's counts whose window has passed; the `sweep` job runs it hourly. */
export const sweepRateLimits = (orgId: string) =>
  withOrg(orgId, async (tx) => {
    const swept = await tx
      .delete(rateLimits)
      .where(lte(rateLimits.resetsAt, sql`now()`))
      .returning({ id: rateLimits.id });

    return swept.length;
  });
