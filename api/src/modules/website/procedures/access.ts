import { randomBytes } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { WebOrigin } from '@erxes/core-contract';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { config } from '#/config.ts';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { WEBSITE_GROUPS, websiteAccess } from '#/db/schema/website.ts';
import { callsCore, needs, signedIn, writes } from '#/orpc.ts';
import { Id } from '#/lib/validation.ts';
import { hashKey } from '../services/keys.ts';
import { keepCoreId, linkedWebsite, saveInCore, websiteRow } from '../services/coreWebsite.ts';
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
  keyPreview: true,
  access: true,
  domain: true,
  name: true,
  origins: true,
});

const Settings = Access.extend({
  address: z.string(),
  /** Core's id for the website: what its sign-in calls name. */
  websiteId: z.string().nullable(),
});

const ADDRESS = `${config.publicUrl}/public/v1`;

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
      keyPreview: websiteAccess.keyPreview,
      access: websiteAccess.access,
      domain: websiteAccess.domain,
      name: websiteAccess.name,
      origins: websiteAccess.origins,
      websiteId: websiteAccess.coreWebsiteId,
    })
    .from(websiteAccess)
    .where(eq(websiteAccess.propertyId, propertyId));

  return {
    ...(row ?? {
      enabled: false,
      keyPreview: null,
      access: [],
      domain: '',
      name,
      origins: [],
      websiteId: null,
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

    await linkedWebsite(orgId, propertyId);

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

const replaceKey = writes(PERMISSIONS.settingsManage)
  .input(InProperty)
  .output(Access.pick({ keyPreview: true }).extend({ key: z.string() }))
  .handler(async ({ input: { propertyId }, context: { tx, member } }) => {
    const { name } = await loadProperty(tx, propertyId);
    const key = `sk_${member.orgId}_${randomBytes(32).toString('hex')}`;
    const keyPreview = `sk_…${key.slice(-4)}`;
    const keyHash = hashKey(key).toString('hex');

    await tx
      .insert(websiteAccess)
      .values({ orgId: member.orgId, propertyId, name, keyHash, keyPreview })
      .onConflictDoUpdate({ target, set: { keyHash, keyPreview } });
    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.website.key_replaced',
      targetType: 'settings',
      targetId: propertyId,
    });

    return { key, keyPreview };
  });

/** Where guests sign in: the website's name and web addresses, saved in core first. */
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

    const coreWebsiteId = await saveInCore(orgId, { id: row.id, name, origins });

    return withOrg(orgId, async (tx) => {
      await tx
        .update(websiteAccess)
        .set({ name, domain, origins })
        .where(eq(websiteAccess.propertyId, propertyId));
      await keepCoreId(tx, propertyId, coreWebsiteId);
      await recordAudit(tx, {
        orgId,
        userId: member.userId,
        action: 'pms.website.sign_in_updated',
        targetType: 'settings',
        targetId: propertyId,
        changes: { propertyId, name, domain, origins },
      });

      return readAccess(tx, propertyId, name);
    });
  });

export const websiteAccessProcedures = { get, update, replaceKey, updateSignIn };
