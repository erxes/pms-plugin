import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { websiteAccess } from '#/db/schema/website.ts';
import { Id } from '#/lib/validation.ts';
import { callsCore } from '#/orpc.ts';
import { logger } from '#/runtime/logger.ts';
import { leavePortal } from '#/modules/website/services/corePortal.ts';
import { assertNoHistory } from '../rules/guards.ts';
import { removeProperty } from '../rules/remove.ts';
import { loadProperty } from './properties.ts';

/**
 * Deletes a property nobody ever booked, stayed at or was charged at, with its rooms, rates,
 * services and website (`removeProperty`); one with that history is archived instead
 * (`PROPERTY_HAS_HISTORY`). Its website then comes off its portal in core, after the
 * property's transaction commits: core's detach writes its own audit entry, which would wait
 * on the chain lock this transaction's entry holds. A detach that fails is logged; the
 * portal then serves nothing of this plugin.
 */
export const remove = callsCore(PERMISSIONS.propertyManage)
  .route({
    summary:
      'Delete a never-used property with its rooms, rates and website, and detach it from its portal; irreversible',
  })
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { member } }) => {
    const website = await withOrg(member.orgId, async (tx) => {
      const property = await loadProperty(tx, input.id);

      await assertNoHistory(tx, property);

      const [row] = await tx
        .select({ id: websiteAccess.id, portalId: websiteAccess.portalId })
        .from(websiteAccess)
        .where(eq(websiteAccess.propertyId, property.id));

      await removeProperty(tx, property.id);
      await recordAudit(tx, {
        orgId: member.orgId,
        userId: member.userId,
        action: 'pms.property.deleted',
        targetType: 'property',
        targetId: property.id,
        targetLabel: property.name,
      });

      return row;
    });

    if (website?.portalId) {
      await leavePortal(member.orgId, website.id).catch((error: unknown) => {
        logger.error(
          { err: error, orgId: member.orgId, propertyId: input.id, websiteId: website.id },
          'deleted property’s website not taken off its portal in core',
        );
      });
    }

    return { id: input.id };
  });
