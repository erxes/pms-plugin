import { eq } from 'drizzle-orm';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { websiteAccess } from '#/db/schema/website.ts';

const rowOf = async (tx: Tx, propertyId: string) => {
  const [row] = await tx
    .select({
      id: websiteAccess.id,
      name: websiteAccess.name,
      origins: websiteAccess.origins,
      coreWebsiteId: websiteAccess.coreWebsiteId,
    })
    .from(websiteAccess)
    .where(eq(websiteAccess.propertyId, propertyId));

  return row;
};

/** The property's website row, made with its defaults if it has none yet. */
export const websiteRow = async (tx: Tx, orgId: string, propertyId: string, name: string) => {
  await tx.insert(websiteAccess).values({ orgId, propertyId, name }).onConflictDoNothing();

  const row = await rowOf(tx, propertyId);

  if (!row) throw new Error(`no website row for property ${propertyId}`);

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

/** Keeps core's id for the property's website. */
export const keepCoreId = async (tx: Tx, propertyId: string, coreWebsiteId: string) => {
  await tx
    .update(websiteAccess)
    .set({ coreWebsiteId })
    .where(eq(websiteAccess.propertyId, propertyId));
};

/**
 * The website's id in core, saved there the first time it is needed (a website made before
 * guests signed in per website has none). Null while the property has no website row.
 */
export const linkedWebsite = async (orgId: string, propertyId: string) => {
  const row = await withOrg(orgId, (tx) => rowOf(tx, propertyId));

  if (!row || row.coreWebsiteId) return row?.coreWebsiteId ?? null;

  const coreWebsiteId = await saveInCore(orgId, row);

  await withOrg(orgId, (tx) => keepCoreId(tx, propertyId, coreWebsiteId));

  return coreWebsiteId;
};

/** The property and web addresses of the website the guest signed in to. */
export const signedInWebsite = async (orgId: string, websiteId: string) => {
  const [row] = await withOrg(orgId, (tx) =>
    tx
      .select({ propertyId: websiteAccess.propertyId, origins: websiteAccess.origins })
      .from(websiteAccess)
      .where(eq(websiteAccess.coreWebsiteId, websiteId)),
  );

  return row?.propertyId ? { propertyId: row.propertyId, origins: row.origins } : null;
};

/** Core's id for the property's website, for what is sent to its guests. */
export const coreWebsiteOf = async (orgId: string, propertyId: string) =>
  (await withOrg(orgId, (tx) => rowOf(tx, propertyId)))?.coreWebsiteId ?? undefined;
