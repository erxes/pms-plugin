import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { websiteAccess } from '#/db/schema/website.ts';
import { Id } from '#/lib/validation.ts';
import { callsCore } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { logger } from '#/runtime/logger.ts';
import { leavePortal } from '#/modules/website/services/corePortal.ts';
import { assertNoHistory } from '../rules/guards.ts';
import { removeProperty } from '../rules/remove.ts';
import {
  assertOnlyImported,
  countReservations,
  productsOf,
  removeReservations,
} from '../rules/removeImported.ts';
import { loadProperty } from './properties.ts';

type Member = { orgId: string; userId: string };

/**
 * Deletes the property in one transaction after `prepare` has checked it and cleared what
 * `removeProperty` doesn't, then takes its website off its portal in core once that commits:
 * core's detach writes its own audit entry, which would wait on the chain lock this
 * transaction's entry holds. A detach that fails is logged; the portal then serves nothing of
 * this plugin.
 */
const deleteProperty = async <T>(
  member: Member,
  id: string,
  prepare: (tx: Tx, property: Awaited<ReturnType<typeof loadProperty>>) => Promise<T>,
) => {
  const { website, prepared } = await withOrg(member.orgId, async (tx) => {
    const property = await loadProperty(tx, id, 'update');
    const before = await prepare(tx, property);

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

    return { website: row, prepared: before };
  });

  if (website?.portalId) {
    await leavePortal(member.orgId, website.id).catch((error: unknown) => {
      logger.error(
        { err: error, orgId: member.orgId, propertyId: id, websiteId: website.id },
        'deleted property’s website not taken off its portal in core',
      );
    });
  }

  return prepared;
};

/**
 * Deletes a property nobody ever booked, stayed at or was charged at, with its rooms, rates,
 * services and website (`removeProperty`); one with that history is archived instead
 * (`PROPERTY_HAS_HISTORY`).
 */
export const remove = callsCore(PERMISSIONS.propertyManage)
  .use(inProperty('id'))
  .route({
    summary:
      'Delete a never-used property with its rooms, rates and website, and detach it from its portal; irreversible',
  })
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { member } }) => {
    await deleteProperty(member, input.id, (tx, property) => assertNoHistory(tx, property));

    return { id: input.id };
  });

/**
 * Throws away a property brought in from an old system, so a wrong import can start over:
 * its imported reservations, stays and folios go with its setup. It refuses one the hotel
 * has used here (`PROPERTY_NOT_IMPORTED`). Core keeps its guests, products and timeline;
 * the answer names the products so the importer can archive them. `preview` only checks and
 * answers, deleting nothing.
 */
export const removeImported = callsCore(PERMISSIONS.reservationImport)
  .use(inProperty('id'))
  .route({
    summary:
      'Delete a property that holds only imported records, with its reservations, stays and folios; irreversible',
  })
  .input(z.object({ id: Id, preview: z.boolean().optional() }))
  .output(z.object({ id: z.string(), reservations: z.int(), productIds: z.array(z.string()) }))
  .handler(async ({ input, context: { member } }) => {
    if (input.preview) {
      return withOrg(member.orgId, async (tx) => {
        const property = await loadProperty(tx, input.id);

        await assertOnlyImported(tx, property);

        return {
          id: input.id,
          reservations: await countReservations(tx, property.id),
          productIds: await productsOf(tx, property.id),
        };
      });
    }

    const removed = await deleteProperty(member, input.id, async (tx, property) => {
      await assertOnlyImported(tx, property);

      const productIds = await productsOf(tx, property.id);
      const reservationCount = await removeReservations(tx, property.id);

      return { reservations: reservationCount, productIds };
    });

    return { id: input.id, ...removed };
  });
