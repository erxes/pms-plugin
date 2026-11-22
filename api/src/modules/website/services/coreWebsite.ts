import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { websiteAccess } from '#/db/schema/website.ts';
import { forgetKeysOf } from './keys.ts';

const rowOf = async (tx: Tx) => {
  const [row] = await tx
    .select({
      id: websiteAccess.id,
      name: websiteAccess.name,
      origins: websiteAccess.origins,
      coreWebsiteId: websiteAccess.coreWebsiteId,
    })
    .from(websiteAccess);

  return row;
};

/** The organisation's website row, made with its defaults if it has none yet. */
export const websiteRow = async (tx: Tx, orgId: string) => {
  await tx.insert(websiteAccess).values({ orgId }).onConflictDoNothing();

  const row = await rowOf(tx);

  if (!row) throw new Error(`no website row for organisation ${orgId}`);

  return row;
};

/** Saves the website in core with its name and web addresses; core answers its id. */
export const saveInCore = async (
  orgId: string,
  website: { id: string; name: string; origins: string[] },
) => {
  const saved = await core.forOrg(orgId).websites.save({
    recordId: website.id,
    name: website.name,
    origins: website.origins,
  });

  return saved.id;
};

/** Keeps core's id for the website; a key remembered without it is forgotten. */
export const keepCoreId = async (tx: Tx, orgId: string, coreWebsiteId: string) => {
  await tx.update(websiteAccess).set({ coreWebsiteId });
  forgetKeysOf(orgId);
};

/**
 * The website's id in core, saved there the first time it is needed (a website made before
 * guests signed in per website has none). Null while the organisation has no website row.
 */
export const linkedWebsite = async (orgId: string) => {
  const row = await withOrg(orgId, rowOf);

  if (!row || row.coreWebsiteId) return row?.coreWebsiteId ?? null;

  const coreWebsiteId = await saveInCore(orgId, row);

  await withOrg(orgId, (tx) => keepCoreId(tx, orgId, coreWebsiteId));

  return coreWebsiteId;
};

/** The web addresses of the website a guest signed in to, or null when it isn't this hotel's. */
export const signedInWebsite = async (orgId: string, websiteId: string) => {
  const row = await withOrg(orgId, rowOf);
  const coreWebsiteId = row && (row.coreWebsiteId ?? (await linkedWebsite(orgId)));

  return row && coreWebsiteId === websiteId ? { origins: row.origins } : null;
};

/** Core's id for the hotel's website, for what is sent to its guests; undefined without one. */
export const coreWebsiteOf = async (orgId: string) =>
  (await withOrg(orgId, rowOf))?.coreWebsiteId ?? undefined;
