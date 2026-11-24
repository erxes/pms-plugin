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
      portalId: websiteAccess.portalId,
      portalShared: websiteAccess.portalShared,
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

/** Saves the website as a portal in core with its name and web addresses; core answers its id. */
export const saveInCore = async (
  orgId: string,
  website: { id: string; name: string; origins: string[] },
) => {
  const saved = await core.forOrg(orgId).portals.save({
    recordId: website.id,
    name: website.name,
    origins: website.origins,
  });

  return saved.id;
};

/** Keeps core's portal id for the property's website, shared with other plugins' records or its own. */
export const keepPortalId = async (
  tx: Tx,
  propertyId: string,
  portalId: string,
  shared = false,
) => {
  await tx
    .update(websiteAccess)
    .set({ portalId, portalShared: shared })
    .where(eq(websiteAccess.propertyId, propertyId));
};

/** The website's row joins a portal made in Settings › Portals. */
export const attachInCore = (orgId: string, portalId: string, recordId: string) =>
  core.forOrg(orgId).portals.attach({ id: portalId, recordId });

/** The website's row comes off its portal in core; the portal and its accounts stay the organisation's. */
export const detachInCore = (orgId: string, recordId: string) =>
  core.forOrg(orgId).portals.detach({ recordId });

/**
 * The website's portal id in core, saved there the first time it is needed (a website made
 * before guests signed in per website has none). Null while the property has no website row.
 */
export const linkedPortal = async (orgId: string, propertyId: string) => {
  const row = await withOrg(orgId, (tx) => rowOf(tx, propertyId));

  if (!row || row.portalId) return row?.portalId ?? null;

  const portalId = await saveInCore(orgId, row);

  await withOrg(orgId, (tx) => keepPortalId(tx, propertyId, portalId));

  return portalId;
};

/** The property, web addresses and API access of the website whose portal the guest signed in to. */
export const signedInWebsite = async (orgId: string, portalId: string) => {
  const [row] = await withOrg(orgId, (tx) =>
    tx
      .select({
        propertyId: websiteAccess.propertyId,
        origins: websiteAccess.origins,
        access: websiteAccess.access,
      })
      .from(websiteAccess)
      .where(eq(websiteAccess.portalId, portalId)),
  );

  return row?.propertyId
    ? { propertyId: row.propertyId, origins: row.origins, access: row.access }
    : null;
};

/** Core's portal id for the property's website, for what is sent to its guests. */
export const portalOf = async (orgId: string, propertyId: string) =>
  (await withOrg(orgId, (tx) => rowOf(tx, propertyId)))?.portalId ?? undefined;
