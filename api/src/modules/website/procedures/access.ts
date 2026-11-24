import { eq } from 'drizzle-orm';
import { WebOrigin } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { config, PLUGIN } from '#/config.ts';
import { PERMISSIONS, core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { WEBSITE_GROUPS, websiteAccess } from '#/db/schema/website.ts';
import { callsCore, needs, signedIn, writes } from '#/orpc.ts';
import { Id } from '#/lib/validation.ts';
import {
  attachInCore,
  detachInCore,
  keepPortalId,
  linkedPortal,
  saveInCore,
  websiteRow,
} from '../services/corePortal.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';

export type WebsiteGroup = (typeof WEBSITE_GROUPS)[number];

const NEEDS: Partial<Record<WebsiteGroup, WebsiteGroup>> = {
  availability: 'catalog',
  booking: 'availability',
};

const withParents = (group: WebsiteGroup): WebsiteGroup[] => {
  const parent = NEEDS[group];

  return parent ? [group, ...withParents(parent)] : [group];
};

const withNeeds = (groups: WebsiteGroup[]) =>
  WEBSITE_GROUPS.filter((group) => groups.flatMap(withParents).includes(group));

const Access = createSelectSchema(websiteAccess).pick({
  enabled: true,
  access: true,
  domain: true,
  name: true,
  origins: true,
});

const Settings = Access.extend({
  address: z.string(),
  /** Core's portal of the website: what its keys and their tokens are for. */
  portalId: z.string().nullable(),
  /** The website shares a portal made in Settings › Portals; core owns its origins. */
  portalShared: z.boolean(),
});

const ADDRESS = `${config.publicUrl}/portal/v1`;

const InProperty = z.object({ propertyId: Id });
const target = [websiteAccess.orgId, websiteAccess.propertyId];

/** Optional hostname for the public site. Sign-in origins are full URLs. */
const Domain = z
  .string()
  .trim()
  .toLowerCase()
  .max(253)
  .refine(
    (domain) =>
      domain === '' || /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/.test(domain),
    'Enter a domain such as book.example.mn',
  );

const readAccess = async (tx: Tx, propertyId: string, name: string) => {
  const [row] = await tx
    .select({
      enabled: websiteAccess.enabled,
      access: websiteAccess.access,
      domain: websiteAccess.domain,
      name: websiteAccess.name,
      origins: websiteAccess.origins,
      portalId: websiteAccess.portalId,
      portalShared: websiteAccess.portalShared,
    })
    .from(websiteAccess)
    .where(eq(websiteAccess.propertyId, propertyId));

  return {
    ...(row ?? {
      enabled: false,
      access: [],
      domain: '',
      name,
      origins: [],
      portalId: null,
      portalShared: false,
    }),
    address: ADDRESS,
  };
};

const get = signedIn
  .use(({ context: { member }, next }) => {
    needs(member, PERMISSIONS.settingsManage, 'see the website settings');

    return next();
  })
  .input(InProperty)
  .output(Settings)
  .handler(async ({ input: { propertyId }, context: { member } }) => {
    const { orgId } = member;
    const { name } = await withOrg(orgId, (tx) => loadProperty(tx, propertyId));

    await linkedPortal(orgId, propertyId);

    return withOrg(orgId, (tx) => readAccess(tx, propertyId, name));
  });

const update = writes(PERMISSIONS.settingsManage)
  .input(
    InProperty.extend({
      enabled: z.boolean(),
      access: z.array(z.enum(WEBSITE_GROUPS)).max(WEBSITE_GROUPS.length),
    }),
  )
  .output(Settings)
  .handler(async ({ input, context: { tx, member } }) => {
    const { propertyId, enabled } = input;
    const { name } = await loadProperty(tx, propertyId);
    const access = withNeeds(input.access);

    await tx
      .insert(websiteAccess)
      .values({ orgId: member.orgId, propertyId, name, enabled, access })
      .onConflictDoUpdate({ target, set: { enabled, access } });
    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.website.access_updated',
      targetType: 'settings',
      targetId: propertyId,
      changes: { propertyId, enabled, access },
    });

    return readAccess(tx, propertyId, name);
  });

/** Where guests sign in: the website's name and web addresses, saved as its portal in core first. */
const updateSignIn = callsCore(PERMISSIONS.settingsManage)
  .input(
    InProperty.extend({
      domain: Domain,
      name: z.string().trim().min(1).max(200),
      origins: z.array(WebOrigin).max(20),
    }),
  )
  .output(Settings)
  .handler(async ({ input, context: { member } }) => {
    const { orgId } = member;
    const { propertyId, name, domain } = input;
    const origins = [...new Set(input.origins)];

    const row = await withOrg(orgId, async (tx) => {
      const property = await loadProperty(tx, propertyId);

      return websiteRow(tx, orgId, propertyId, property.name);
    });

    // A shared website's portal name and web addresses are the portal's, set in
    // Settings › Portals: its own name and public domain stay the website's, and it stays shared.
    const shared = row.portalShared;
    const portalId = shared ? null : await saveInCore(orgId, { id: row.id, name, origins });

    return withOrg(orgId, async (tx) => {
      await tx
        .update(websiteAccess)
        .set({ name, domain, ...(shared ? {} : { origins }) })
        .where(eq(websiteAccess.propertyId, propertyId));

      if (portalId) await keepPortalId(tx, propertyId, portalId);
      await recordAudit(tx, {
        orgId,
        userId: member.userId,
        action: 'pms.website.sign_in_updated',
        targetType: 'settings',
        targetId: propertyId,
        changes: { propertyId, name, domain, ...(shared ? {} : { origins }) },
      });

      return readAccess(tx, propertyId, name);
    });
  });

/** A portal of the organisation in core, with its plugins; 404 when core has no such portal. */
const sharedPortal = (orgId: string, portalId: string) =>
  core
    .forOrg(orgId)
    .portals.get({ id: portalId })
    .catch((error: unknown) => {
      if (error instanceof ORPCError && error.code === 'NOT_FOUND')
        throw new ORPCError('NOT_FOUND', { message: 'No such portal' });

      throw error;
    });

/** The portals a website may join, each with the plugins already on it. */
const portals = callsCore(PERMISSIONS.settingsManage)
  .input(InProperty)
  .output(z.array(z.object({ id: z.string(), name: z.string(), plugins: z.array(z.string()) })))
  .handler(async ({ input, context: { member } }) => {
    await withOrg(member.orgId, (tx) => loadProperty(tx, input.propertyId));

    const { data } = await core.forOrg(member.orgId).portals.list({});

    return data.map((portal) => ({ id: portal.id, name: portal.name, plugins: portal.plugins }));
  });

/**
 * Puts the property's website on a portal made in Settings › Portals: its guests then sign in
 * once for every plugin on it. The website's own portal stays in core, no record's.
 */
const attach = callsCore(PERMISSIONS.settingsManage)
  .input(InProperty.extend({ portalId: Id }))
  .output(Settings)
  .handler(async ({ input, context: { member } }) => {
    const { orgId } = member;
    const { propertyId, portalId } = input;

    const row = await withOrg(orgId, async (tx) => {
      const property = await loadProperty(tx, propertyId);

      return websiteRow(tx, orgId, propertyId, property.name);
    });

    const portal = await sharedPortal(orgId, portalId);

    if (portal.plugins.includes(PLUGIN))
      throw new ORPCError('BAD_REQUEST', {
        message: 'That portal already has a hotel website on it — a portal takes one',
      });

    // Core's attach runs inside the website's transaction, so a refusal from core changes nothing
    // here, and before the website's audit entry: that entry holds the organisation's audit
    // chain until commit, and core's own entry for the attach would wait on it.
    return withOrg(orgId, async (tx) => {
      await tx
        .update(websiteAccess)
        .set({ origins: portal.origins })
        .where(eq(websiteAccess.propertyId, propertyId));
      await keepPortalId(tx, propertyId, portalId, true);
      await attachInCore(orgId, portalId, row.id);
      await recordAudit(tx, {
        orgId,
        userId: member.userId,
        action: 'pms.website.portal_attached',
        targetType: 'settings',
        targetId: propertyId,
        changes: { propertyId, portalId },
      });

      return readAccess(tx, propertyId, row.name);
    });
  });

/**
 * Takes the website off the portal it shares and makes it one of its own again, so its sign-in
 * settings are its to edit. The shared portal and its accounts stay the organisation's.
 */
const detach = callsCore(PERMISSIONS.settingsManage)
  .input(InProperty)
  .output(Settings)
  .handler(async ({ input, context: { member } }) => {
    const { orgId } = member;
    const { propertyId } = input;

    const row = await withOrg(orgId, async (tx) => {
      const property = await loadProperty(tx, propertyId);

      return websiteRow(tx, orgId, propertyId, property.name);
    });

    if (!row.portalShared)
      throw new ORPCError('BAD_REQUEST', { message: 'This website is on its own portal' });

    await detachInCore(orgId, row.id).catch((error: unknown) => {
      if (error instanceof ORPCError && error.code === 'UNKNOWN_PORTAL') return;

      throw error;
    });

    // The website's own portal starts at the shared portal's web addresses as they are now.
    const origins = row.portalId
      ? await core
          .forOrg(orgId)
          .portals.get({ id: row.portalId })
          .then((portal) => portal.origins)
          .catch(() => row.origins)
      : row.origins;

    const portalId = await saveInCore(orgId, { id: row.id, name: row.name, origins });

    return withOrg(orgId, async (tx) => {
      await tx
        .update(websiteAccess)
        .set({ origins })
        .where(eq(websiteAccess.propertyId, propertyId));
      await keepPortalId(tx, propertyId, portalId);
      await recordAudit(tx, {
        orgId,
        userId: member.userId,
        action: 'pms.website.portal_detached',
        targetType: 'settings',
        targetId: propertyId,
        changes: { propertyId, portalId },
      });

      return readAccess(tx, propertyId, row.name);
    });
  });

export const websiteAccessProcedures = { get, update, updateSignIn, portals, attach, detach };
