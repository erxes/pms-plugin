import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { inArray } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { config } from '#/config.ts';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { properties } from '#/db/schema/property.ts';
import { WEBSITE_GROUPS, websiteAccess } from '#/db/schema/website.ts';
import { reads, writes } from '#/orpc.ts';
import { Id } from '../shared.ts';
import { fail } from '#/errors.ts';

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

const hashKey = (key: string) => createHash('sha256').update(key).digest();

const KEY = /^sk_([\w-]{1,100})_[0-9a-f]{64}$/;

export const orgOfKey = (key: string) => KEY.exec(key)?.[1] ?? null;

export const keyMatches = (key: string, hash: string | null) =>
  hash !== null && timingSafeEqual(hashKey(key), Buffer.from(hash, 'hex'));

const Access = createSelectSchema(websiteAccess).pick({
  enabled: true,
  keyPreview: true,
  access: true,
  propertyIds: true,
});

const Settings = Access.extend({ address: z.string() });

const ADDRESS = `${config.publicUrl}/public/v1`;

const readAccess = async (tx: Tx) => {
  const [row] = await tx
    .select({
      enabled: websiteAccess.enabled,
      keyPreview: websiteAccess.keyPreview,
      access: websiteAccess.access,
      propertyIds: websiteAccess.propertyIds,
    })
    .from(websiteAccess);

  return {
    ...(row ?? { enabled: false, keyPreview: null, access: [], propertyIds: [] }),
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

const get = reads(PERMISSIONS.settingsManage)
  .output(Settings)
  .handler(({ context: { tx } }) => readAccess(tx));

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

    return { key, keyPreview };
  });

export const websiteAccessProcedures = { get, update, replaceKey };
