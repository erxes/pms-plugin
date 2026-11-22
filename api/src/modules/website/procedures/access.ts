import { randomBytes } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { WebOrigin } from '@erxes/core-contract';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { config } from '#/config.ts';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { properties } from '#/db/schema/property.ts';
import { WEBSITE_GROUPS, WEBSITE_NAME, websiteAccess } from '#/db/schema/website.ts';
import { callsCore, needs, signedIn, writes } from '#/orpc.ts';
import { Id } from '#/lib/validation.ts';
import { forgetKeysOf, hashKey } from '../services/keys.ts';
import { keepCoreId, linkedWebsite, saveInCore, websiteRow } from '../services/coreWebsite.ts';
import { fail } from '#/lib/errors.ts';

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
  propertyIds: true,
  name: true,
  origins: true,
});

const Settings = Access.extend({
  address: z.string(),
  /** Core's id for the website: what its sign-in calls name. */
  websiteId: z.string().nullable(),
});

const ADDRESS = `${config.publicUrl}/public/v1`;

const readAccess = async (tx: Tx) => {
  const [row] = await tx
    .select({
      enabled: websiteAccess.enabled,
      keyPreview: websiteAccess.keyPreview,
      access: websiteAccess.access,
      propertyIds: websiteAccess.propertyIds,
      name: websiteAccess.name,
      origins: websiteAccess.origins,
      websiteId: websiteAccess.coreWebsiteId,
    })
    .from(websiteAccess);

  return {
    ...(row ?? {
      enabled: false,
      keyPreview: null,
      access: [],
      propertyIds: [],
      name: WEBSITE_NAME,
      origins: [],
      websiteId: null,
    }),
    address: ADDRESS,
  };
};

const assertOwnProperties = async (tx: Tx, ids: string[]) => {
  if (!ids.length) return;

  const known = await tx
    .select({ id: properties.id })
    .from(properties)
    .where(inArray(properties.id, ids));

  if (known.length !== new Set(ids).size)
    throw fail('NOT_FOUND', 'No such property', { record: 'property' });
};

/** A website made before guests signed in per website gets its core id here. */
const get = signedIn.output(Settings).handler(async ({ context: { member } }) => {
  needs(member, PERMISSIONS.settingsManage, 'see the website settings');
  await linkedWebsite(member.orgId);

  return withOrg(member.orgId, readAccess);
});

const update = writes(PERMISSIONS.settingsManage)
  .input(
    z.object({
      enabled: z.boolean(),
      access: z.array(z.enum(WEBSITE_GROUPS)).max(WEBSITE_GROUPS.length),
      propertyIds: z.array(Id).max(200),
    }),
  )
  .output(Settings)
  .handler(async ({ input, context: { tx, member } }) => {
    const access = withNeeds(input.access);
    const propertyIds = [...new Set(input.propertyIds)];

    await assertOwnProperties(tx, propertyIds);
    await tx
      .insert(websiteAccess)
      .values({ orgId: member.orgId, enabled: input.enabled, access, propertyIds })
      .onConflictDoUpdate({
        target: websiteAccess.orgId,
        set: { enabled: input.enabled, access, propertyIds },
      });
    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.website.access_updated',
      targetType: 'settings',
      targetId: 'website',
      changes: { enabled: input.enabled, access, propertyIds },
    });
    forgetKeysOf(member.orgId);

    return readAccess(tx);
  });

const replaceKey = writes(PERMISSIONS.settingsManage)
  .output(Access.pick({ keyPreview: true }).extend({ key: z.string() }))
  .handler(async ({ context: { tx, member } }) => {
    const key = `sk_${member.orgId}_${randomBytes(32).toString('hex')}`;
    const keyPreview = `sk_…${key.slice(-4)}`;
    const keyHash = hashKey(key).toString('hex');

    await tx
      .insert(websiteAccess)
      .values({ orgId: member.orgId, keyHash, keyPreview })
      .onConflictDoUpdate({ target: websiteAccess.orgId, set: { keyHash, keyPreview } });
    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: 'pms.website.key_replaced',
      targetType: 'settings',
      targetId: 'website',
    });
    forgetKeysOf(member.orgId);

    return { key, keyPreview };
  });

/** Where guests sign in: the website's name and web addresses, saved in core first. */
const updateSignIn = callsCore(PERMISSIONS.settingsManage)
  .input(
    z.object({
      name: z.string().trim().min(1).max(200),
      origins: z.array(WebOrigin).max(20),
    }),
  )
  .output(Settings)
  .handler(async ({ input, context: { member } }) => {
    const { orgId } = member;
    const origins = [...new Set(input.origins)];
    const row = await withOrg(orgId, (tx) => websiteRow(tx, orgId));
    const coreWebsiteId = await saveInCore(orgId, { id: row.id, name: input.name, origins });

    return withOrg(orgId, async (tx) => {
      await tx.update(websiteAccess).set({ name: input.name, origins });
      await keepCoreId(tx, orgId, coreWebsiteId);
      await recordAudit(tx, {
        orgId,
        userId: member.userId,
        action: 'pms.website.sign_in_updated',
        targetType: 'settings',
        targetId: 'website',
        changes: { name: input.name, origins },
      });

      return readAccess(tx);
    });
  });

export const websiteAccessProcedures = { get, update, replaceKey, updateSignIn };
