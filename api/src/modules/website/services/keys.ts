import { createHash, timingSafeEqual } from 'node:crypto';
import { withOrg } from '#/db/client.ts';
import { websiteAccess } from '#/db/schema/website.ts';
import type { Site } from '../middleware/site.ts';

type KeySite = Omit<Site, 'customer'>;

const REMEMBERED_MS = 5 * 60_000;
const FAILED_A_MINUTE = 30;

/** Keys that checked out lately, by their hash, so a flood of wrong ones cannot lock them out. */
const good = new Map<string, { site: KeySite; until: number }>();

/** Calls that sent a wrong key, by the address they came from. */
const failed = new Map<string, { count: number; until: number }>();

export const hashKey = (key: string) => createHash('sha256').update(key).digest();

const KEY = /^sk_([\w-]{1,100})_[0-9a-f]{64}$/;

const orgOfKey = (key: string) => KEY.exec(key)?.[1] ?? null;

const keyMatches = (key: string, hash: string | null) =>
  hash !== null && timingSafeEqual(hashKey(key), Buffer.from(hash, 'hex'));

const hashOf = (key: string) => hashKey(key).toString('hex');

/** The organisation's website and its key's hash, while its API is on. */
const enabledSite = async (orgId: string) => {
  const [row] = await withOrg(orgId, (tx) => tx.select().from(websiteAccess));

  return row?.enabled
    ? {
        site: {
          orgId,
          access: row.access,
          propertyIds: row.propertyIds,
          websiteId: row.coreWebsiteId,
        },
        keyHash: row.keyHash,
      }
    : null;
};

const readSite = async (key: string): Promise<KeySite | null> => {
  const orgId = orgOfKey(key);
  const found = orgId ? await enabledSite(orgId) : null;

  return found && keyMatches(key, found.keyHash) ? found.site : null;
};

/** The website of the organisation a core customer token names, while its API is on. */
export const siteOfOrg = async (orgId: string) => (await enabledSite(orgId))?.site ?? null;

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
 * The website a key stands for. Checking a key reads the database, so an address that sent
 * thirty wrong keys in a minute gets no more checks until the minute ends: `flooding` then,
 * for anything but a key that checked out in the last five minutes.
 */
export const siteOfKey = async (
  key: string,
  from: string,
): Promise<KeySite | 'flooding' | null> => {
  const hash = hashOf(key);

  if (flooding(from)) {
    const known = good.get(hash);

    return known && known.until > Date.now() ? known.site : 'flooding';
  }

  const site = await readSite(key);

  if (site) good.set(hash, { site, until: Date.now() + REMEMBERED_MS });
  else noteFailure(from);

  return site;
};

/** After the hotel changed its key or what the website may do: nothing remembered stands. */
export const forgetKeysOf = (orgId: string) => {
  for (const [hash, { site }] of good) if (site.orgId === orgId) good.delete(hash);
};
