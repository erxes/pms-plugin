import { asc } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { roles } from '#/db/schema/staff.ts';
import { reads } from '#/orpc.ts';
import { acrossProperties } from '../scope.ts';
import { ensurePresets } from '../services/rights.ts';

const Role = z.object({
  id: z.string(),
  presetKey: z.string().nullable(),
  name: z.string(),
  description: z.string(),
  permissions: z.array(z.string()),
});

// Roles are the organisation's, set by a member who works in every property.
const list = reads(PERMISSIONS.propertyManage)
  .use(acrossProperties)
  .route({ summary: 'List the PMS roles: the presets and the organisation’s own' })
  .output(z.object({ items: z.array(Role) }))
  .handler(async ({ context: { member, tx } }) => {
    await ensurePresets(tx, member.orgId);

    const items = await tx
      .select({
        id: roles.id,
        presetKey: roles.presetKey,
        name: roles.name,
        description: roles.description,
        permissions: roles.permissions,
      })
      .from(roles)
      .orderBy(asc(roles.name));

    return { items };
  });

export const roleProcedures = { list };
