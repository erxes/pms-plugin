import { createHash } from 'node:crypto';
import { and, eq, type SQL } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { websiteAccess } from '#/db/schema/website.ts';
import type { Site } from '../middleware/site.ts';

type KeySite = Omit<Site, 'customer'>;

const REMEMBERED_MS = 5 * 60_000;
const FAILED_A_MINUTE = 30;

/** Keys that checked out lately, by their hash, so a flood of wrong ones cannot lock them out. */
const good = new Map<string, number>();

/** Calls that sent a wrong key, by the address they came from. */
const failed = new Map<string, { count: number; until: number }>();

export const hashKey = (key: string) => createHash('sha256').update(key).digest();

const KEY = /^sk_([\w-]{1,100})_[0-9a-f]{64}$/;

const orgOfKey = (key: string) => KEY.exec(key)?.[1] ?? null;

const hashOf = (key: string) => hashKey(key).toString('hex');

/** The property website `which` picks in an organisation, while its API is on. */
const enabledSite = async (orgId: string, which: SQL): Promise<KeySite | null> => {
  const [row] = await withOrg(orgId, (tx) =>
    tx
      .select({
        propertyId: websiteAccess.propertyId,
        access: websiteAccess.access,
        websiteId: websiteAccess.coreWebsiteId,
      })
      .from(websiteAccess)
      .where(and(which, eq(websiteAccess.enabled, true))),
  );

  return row?.propertyId
    ? { orgId, access: row.access, propertyId: row.propertyId, websiteId: row.websiteId }
    : null;
};

const readSite = async (key: string, hash: string) => {
  const orgId = orgOfKey(key);

  return orgId ? enabledSite(orgId, eq(websiteAccess.keyHash, hash)) : null;
};

/** The property website a core customer token was issued for, while its API is on. */
export const siteOfWebsite = (orgId: string, websiteId: string) =>
  enabledSite(orgId, eq(websiteAccess.coreWebsiteId, websiteId));

const flooding = (from: string) => {
  const seen = failed.get(from);

  if (seen && seen.until <= Date.now()) failed.delete(from);

  return (failed.get(from)?.count ?? 0) >= FAILED_A_MINUTE;
};

const noteFailure = (from: string) => {
  // Addresses come and go: the ones whose minute ended are dropped as new ones fail.
  if (failed.size > 10_000) {
    for (const [address, entry] of failed) if (entry.until <= Date.now()) failed.delete(address);
  }

  const seen = failed.get(from);

  failed.set(from, {
    count: (seen?.count ?? 0) + 1,
    until: seen?.until ?? Date.now() + 60_000,
  });
};

/**
 * After a flood of wrong keys, only recently valid keys reach the database.
 * Their access is still checked so a replaced key cannot work on another replica.
 */
export const siteOfKey = async (
  key: string,
  from: string,
): Promise<KeySite | 'flooding' | null> => {
  const hash = hashOf(key);
  const now = Date.now();
  const blocked = flooding(from);

  if (blocked && (good.get(hash) ?? 0) <= now) return 'flooding';

  const site = await readSite(key, hash);

  if (site) {
    if (good.size > 10_000) {
      for (const [remembered, until] of good) if (until <= now) good.delete(remembered);
    }

    good.set(hash, now + REMEMBERED_MS);

    return site;
  }

  good.delete(hash);

  if (blocked) return 'flooding';

  noteFailure(from);

  return null;
};
