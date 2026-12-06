import { eq, not } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { config } from '#/config.ts';
import { PERMISSIONS, core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { websiteAccess } from '#/db/schema/website.ts';
import { WEBSITE_GROUPS } from '../rules/groups.ts';
import { callsCore, reads, readsCore, writes } from '#/orpc.ts';
import { Id } from '#/lib/validation.ts';
import { inProperty } from '#/modules/access/scope.ts';
import {
  accessibleProperties,
  accessOf,
  type PropertyAccess,
} from '#/modules/access/services/access.ts';
import { joinPortal, keepPortal, PortalChoice, websiteRow } from '../services/corePortal.ts';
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
});

const Settings = Access.extend({
  address: z.string(),
  /** Core's portal of the website: what its keys and their tokens are for. Null until picked. */
  portalId: z.string().nullable(),
});

const ADDRESS = `${config.publicUrl}/portal/v1`;

const InProperty = z.object({ propertyId: Id });
const target = [websiteAccess.orgId, websiteAccess.propertyId];

/** Optional hostname for the public site. */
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

const readAccess = async (tx: Tx, propertyId: string) => {
  const [row] = await tx
    .select({
      enabled: websiteAccess.enabled,
      access: websiteAccess.access,
      domain: websiteAccess.domain,
      portalId: websiteAccess.portalId,
    })
    .from(websiteAccess)
    .where(eq(websiteAccess.propertyId, propertyId));

  return {
    ...(row ?? { enabled: false, access: [], domain: '', portalId: null }),
    address: ADDRESS,
  };
};

const get = reads(PERMISSIONS.settingsManage)
  .use(inProperty())
  .route({
    summary:
      "Get a property's public website API settings: on or off, allowed groups, domain, portal and address",
  })
  .input(InProperty)
  .output(Settings)
  .handler(async ({ input: { propertyId }, context: { tx } }) => {
    await loadProperty(tx, propertyId);

    return readAccess(tx, propertyId);
  });

const update = writes(PERMISSIONS.settingsManage)
  .use(inProperty())
  .route({
    summary:
      "Turn a property's website API on or off and set what it exposes; each group adds the ones it needs",
  })
  .input(
    InProperty.extend({
      enabled: z.boolean(),
      access: z.array(z.enum(WEBSITE_GROUPS)).max(WEBSITE_GROUPS.length),
    }),
  )
  .output(Settings)
  .handler(async ({ input, context: { tx, member } }) => {
    const { propertyId, enabled } = input;
    await loadProperty(tx, propertyId);

    const access = withNeeds(input.access);

    await tx
      .insert(websiteAccess)
      .values({ orgId: member.orgId, propertyId, enabled, access })
      .onConflictDoUpdate({ target, set: { enabled, access } });
    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.website.access_updated',
      targetType: 'settings',
      targetId: propertyId,
      changes: { propertyId, enabled, access },
    });

    return readAccess(tx, propertyId);
  });

/** The public booking site's host name, for staff and the site's developers; core never sees it. */
const setDomain = writes(PERMISSIONS.settingsManage)
  .use(inProperty())
  .route({
    summary:
      "Set or clear the host name of a property's public booking site, such as book.example.mn",
  })
  .input(InProperty.extend({ domain: Domain }))
  .output(Settings)
  .handler(async ({ input: { propertyId, domain }, context: { tx, member } }) => {
    await loadProperty(tx, propertyId);
    await tx
      .insert(websiteAccess)
      .values({ orgId: member.orgId, propertyId, domain })
      .onConflictDoUpdate({ target, set: { domain } });
    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.website.domain_updated',
      targetType: 'settings',
      targetId: propertyId,
      changes: { propertyId, domain },
    });

    return readAccess(tx, propertyId);
  });

/** The portals of the websites of properties the member may not work in. */
const portalsElsewhere = async (tx: Tx, access: PropertyAccess) => {
  const theirs = accessibleProperties(access, websiteAccess.propertyId);

  if (!theirs) return new Set<string>();

  const rows = await tx
    .select({ portalId: websiteAccess.portalId })
    .from(websiteAccess)
    .where(not(theirs));

  return new Set(rows.flatMap((row) => (row.portalId === null ? [] : [row.portalId])));
};

/**
 * The organisation's portals, each with the plugins already on it: where a website may go. For
 * the property create form too, which has no property yet. One holding the website of a property
 * the member does not work in is left out.
 */
const portals = readsCore([PERMISSIONS.settingsManage, PERMISSIONS.propertyManage])
  .route({
    summary:
      "List the organisation's core portals with the plugins on each, where a property website can go",
  })
  .output(z.array(z.object({ id: z.string(), name: z.string(), plugins: z.array(z.string()) })))
  .handler(async ({ context: { member } }) => {
    const hidden = await withOrg(member.orgId, async (tx) =>
      portalsElsewhere(tx, await accessOf(tx, member)),
    );

    const { data } = await core.forOrg(member.orgId).portals.list({});

    return data
      .filter((portal) => !hidden.has(portal.id))
      .map((portal) => ({ id: portal.id, name: portal.name, plugins: portal.plugins }));
  });

/**
 * Moves the property's website to a portal made in Settings › Portals or to a new one. Core is
 * called before the website's transaction, which then keeps the portal id with its audit entry.
 */
const setPortal = callsCore(PERMISSIONS.settingsManage)
  .use(inProperty())
  .route({
    summary: "Move a property's website to an existing core portal or a new one created in core",
  })
  .input(InProperty.extend({ portal: PortalChoice }))
  .output(Settings)
  .handler(async ({ input: { propertyId, portal }, context: { member } }) => {
    const { orgId } = member;

    const row = await withOrg(orgId, async (tx) => {
      await loadProperty(tx, propertyId);

      return websiteRow(tx, orgId, propertyId);
    });

    const portalId = await joinPortal(orgId, row, portal);

    return withOrg(orgId, async (tx) => {
      await keepPortal(tx, member, propertyId, portalId);

      return readAccess(tx, propertyId);
    });
  });

export const websiteAccessProcedures = { get, update, setDomain, portals, setPortal };
