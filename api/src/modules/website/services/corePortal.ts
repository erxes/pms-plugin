import { WebOrigin } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { and, eq, ne } from 'drizzle-orm';
import { z } from 'zod';
import { PLUGIN } from '#/config.ts';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { websiteAccess } from '#/db/schema/website.ts';
import { Id } from '#/lib/validation.ts';

/**
 * Where a property's website signs its guests in, as a member chooses it: a portal made in
 * Settings › Portals that has no hotel website yet, or a new one with this name and these web
 * addresses. Core owns both after that; the plugin never renames or re-addresses a portal.
 */
export const PortalChoice = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('existing'), portalId: Id }),
  z.object({
    kind: z.literal('new'),
    name: z.string().trim().min(1).max(200),
    origins: z.array(WebOrigin).max(20),
  }),
]);

export type PortalChoice = z.infer<typeof PortalChoice>;

/** The property's website row, made with its defaults (API off, no portal) if it has none yet. */
export const websiteRow = async (tx: Tx, orgId: string, propertyId: string) => {
  await tx.insert(websiteAccess).values({ orgId, propertyId }).onConflictDoNothing();

  const [row] = await tx
    .select({ id: websiteAccess.id, portalId: websiteAccess.portalId })
    .from(websiteAccess)
    .where(eq(websiteAccess.propertyId, propertyId));

  if (!row) throw new Error(`no website row for property ${propertyId}`);

  return row;
};

/** A portal of the organisation in core, with its plugins; 404 when core has no such portal. */
const portalIn = (orgId: string, portalId: string) =>
  core
    .forOrg(orgId)
    .portals.get({ id: portalId })
    .catch((error: unknown) => {
      if (error instanceof ORPCError && error.code === 'NOT_FOUND')
        throw new ORPCError('NOT_FOUND', { message: 'No such portal' });

      throw error;
    });

/** A portal a website may join: core has it, and no hotel website is on it. */
export const freePortal = async (orgId: string, portalId: string) => {
  const portal = await portalIn(orgId, portalId);

  if (portal.plugins.includes(PLUGIN))
    throw new ORPCError('BAD_REQUEST', {
      message: 'That portal already has a hotel website on it — a portal takes one',
    });

  return portal;
};

/**
 * Takes the website row off its portal in core; the portal and its accounts stay the
 * organisation's. A row on no portal is fine. Call it outside any transaction that wrote an
 * audit entry (see `joinPortal`).
 */
export const leavePortal = (orgId: string, websiteId: string) =>
  core
    .forOrg(orgId)
    .portals.detach({ recordId: websiteId })
    .then(() => undefined)
    .catch((error: unknown) => {
      if (error instanceof ORPCError && error.code === 'UNKNOWN_PORTAL') return;

      throw error;
    });

/**
 * Puts the website row on the chosen portal in core and answers its id. Call it outside any
 * transaction that wrote an audit entry: core's attach, save and detach write their own entries
 * for the organisation, and would wait on the chain lock that transaction holds until commit.
 */
export const joinPortal = async (
  orgId: string,
  website: { id: string; portalId: string | null },
  choice: PortalChoice,
) => {
  const portals = core.forOrg(orgId).portals;

  if (choice.kind === 'existing') {
    if (choice.portalId === website.portalId) return choice.portalId;

    const portal = await freePortal(orgId, choice.portalId);

    await portals.attach({ id: portal.id, recordId: website.id });

    return portal.id;
  }

  // Off its portal first, so core's save makes a new portal instead of renaming that one.
  if (website.portalId) await leavePortal(orgId, website.id);

  const saved = await portals.save({
    recordId: website.id,
    name: choice.name,
    origins: [...new Set(choice.origins)],
  });

  return saved.id;
};

/** Keeps the portal core put the property's website on, with its audit entry. */
export const keepPortal = async (
  tx: Tx,
  member: { orgId: string; userId: string },
  propertyId: string,
  portalId: string,
) => {
  // Core holds one hotel website per portal: a row still naming this one is stale.
  await tx
    .update(websiteAccess)
    .set({ portalId: null })
    .where(and(eq(websiteAccess.portalId, portalId), ne(websiteAccess.propertyId, propertyId)));
  await tx.update(websiteAccess).set({ portalId }).where(eq(websiteAccess.propertyId, propertyId));
  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: 'pms.website.portal_set',
    targetType: 'settings',
    targetId: propertyId,
    changes: { propertyId, portalId },
  });
};

const ORIGINS_TTL = 60_000;

const originsCache = new Map<string, { origins: string[]; until: number }>();

/** A portal's web addresses as core has them now, read again after a minute; null once it is gone. */
const originsOf = async (orgId: string, portalId: string) => {
  const key = `${orgId}:${portalId}`;
  const cached = originsCache.get(key);

  if (cached && cached.until > Date.now()) return cached.origins;

  const portal = await core
    .forOrg(orgId)
    .portals.get({ id: portalId })
    .catch((error: unknown) => {
      if (error instanceof ORPCError && error.code === 'NOT_FOUND') return null;

      throw error;
    });

  if (!portal) return null;

  const { origins } = portal;

  originsCache.set(key, { origins, until: Date.now() + ORIGINS_TTL });

  return origins;
};

/** The property, web addresses and API access of the website whose portal the guest signed in to. */
export const signedInWebsite = async (orgId: string, portalId: string) => {
  const [row] = await withOrg(orgId, (tx) =>
    tx
      .select({ propertyId: websiteAccess.propertyId, access: websiteAccess.access })
      .from(websiteAccess)
      .where(eq(websiteAccess.portalId, portalId)),
  );

  const origins = row?.propertyId ? await originsOf(orgId, portalId) : null;

  return row?.propertyId && origins
    ? { propertyId: row.propertyId, origins, access: row.access }
    : null;
};

/** Core's portal id for the property's website, for what is sent to its guests; none without one. */
export const portalOf = async (orgId: string, propertyId: string) => {
  const [row] = await withOrg(orgId, (tx) =>
    tx
      .select({ portalId: websiteAccess.portalId })
      .from(websiteAccess)
      .where(eq(websiteAccess.propertyId, propertyId)),
  );

  return row?.portalId ?? undefined;
};
