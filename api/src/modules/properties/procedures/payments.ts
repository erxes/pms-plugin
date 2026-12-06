import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { publishChange, recordAudit } from '#/db/outbox.ts';
import { properties } from '#/db/schema/property.ts';
import { fail, found } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import { callsCore, readsCore } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import {
  activeGateways,
  EbarimtConfig,
  ebarimtConfigs,
  Gateway,
  offeredOf,
  paymentChoiceOf,
} from '#/modules/folios/services/gateways.ts';

const Choice = z.object({
  /** The gateways the property offers, the first shown first; none: core's default. */
  gatewayIds: z.array(z.string()),
  /** The eBarimt config that issues its receipts; null: the organisation's default. */
  ebarimtId: z.string().nullable(),
});

/**
 * Settings › Payments for a property: core's active gateways and eBarimt configs, and what the
 * property picked of them. A pick core no longer has is left out.
 */
const payments = readsCore(PERMISSIONS.view)
  .use(inProperty())
  .route({
    summary:
      "Get core's active payment gateways and eBarimt configs, and which ones a property picked",
  })
  .input(z.object({ propertyId: Id }))
  .output(Choice.extend({ gateways: z.array(Gateway), ebarimtConfigs: z.array(EbarimtConfig) }))
  .handler(async ({ input, context: { member } }) => {
    const choice = await withOrg(member.orgId, (tx) => paymentChoiceOf(tx, input.propertyId));

    const [gateways, configs] = await Promise.all([
      activeGateways(member.orgId),
      ebarimtConfigs(member.orgId),
    ]);

    return {
      gateways,
      ebarimtConfigs: configs,
      gatewayIds: offeredOf(choice, gateways),
      ebarimtId: configs.find((config) => config.id === choice.ebarimtId)?.id ?? null,
    };
  });

/**
 * The property's gateways and eBarimt config. Each must be in core now: an active gateway, a
 * config of any status. Core is asked first; the property is written after, in its own
 * transaction.
 */
const setPayments = callsCore(PERMISSIONS.settingsManage)
  .use(inProperty())
  .route({
    summary:
      "Set a property's payment gateways, in display order, and its eBarimt config; each is checked in core",
  })
  .input(
    z.object({
      propertyId: Id,
      gatewayIds: z
        .array(Id)
        .max(20)
        .refine((ids) => new Set(ids).size === ids.length, 'Each gateway once'),
      ebarimtId: Id.nullable(),
    }),
  )
  .output(Choice)
  .handler(async ({ input, context: { member } }) => {
    const [gateways, configs] = await Promise.all([
      input.gatewayIds.length ? activeGateways(member.orgId) : [],
      input.ebarimtId ? ebarimtConfigs(member.orgId) : [],
    ]);

    const gone = input.gatewayIds.find((id) => !gateways.some((gateway) => gateway.id === id));

    if (gone) {
      throw fail('NO_GATEWAY', 'erxes has no such gateway turned on', { gatewayId: gone });
    }

    if (input.ebarimtId && !configs.some((config) => config.id === input.ebarimtId)) {
      throw fail('NO_EBARIMT', 'erxes has no such eBarimt config', { ebarimtId: input.ebarimtId });
    }

    return withOrg(member.orgId, async (tx) => {
      const before = await paymentChoiceOf(tx, input.propertyId);
      const changes = { paymentGatewayIds: input.gatewayIds, ebarimtId: input.ebarimtId };

      const [saved] = await tx
        .update(properties)
        .set(changes)
        .where(eq(properties.id, input.propertyId))
        .returning({
          name: properties.name,
          gatewayIds: properties.paymentGatewayIds,
          ebarimtId: properties.ebarimtId,
        });

      const property = found(saved, 'property');

      await recordAudit(tx, {
        orgId: member.orgId,
        userId: member.userId,
        action: 'pms.property.payments_changed',
        targetType: 'property',
        targetId: input.propertyId,
        targetLabel: property.name,
        changes: { before, after: changes },
      });

      await publishChange(tx, member, {
        entityType: 'property',
        entityId: input.propertyId,
        summary: `${property.name}'s payments were changed`,
        changes,
      });

      return { gatewayIds: property.gatewayIds, ebarimtId: property.ebarimtId };
    });
  });

export const propertyPaymentProcedures = { payments, setPayments };
