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
  paymentChoiceColumns,
  paymentChoiceOf,
} from '#/modules/folios/services/gateways.ts';
import { summary } from '#/manifest/summaries.ts';

const Choice = z.object({
  /** The gateways the property offers, the first shown first; none: core's default. */
  gatewayIds: z.array(z.string()),
  /** Alternate accounts by gateway kind for invoices requested without a receipt. */
  noReceiptGatewayIds: z.array(z.string()),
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
      gatewayIds: offeredOf(choice.paymentGatewayIds, gateways),
      noReceiptGatewayIds: offeredOf(choice.noReceiptGatewayIds, gateways),
      ebarimtId: configs.find((config) => config.id === choice.ebarimtId)?.id ?? null,
    };
  });

const GatewayIds = z
  .array(Id)
  .max(20)
  .refine((ids) => new Set(ids).size === ids.length, 'Each gateway once');

/**
 * The property's gateways and eBarimt config. Each must be in core now: an active gateway, a
 * config of any status. Core is asked first; the property is written after, in its own
 * transaction.
 */
const setPayments = callsCore(PERMISSIONS.settingsManage)
  .use(inProperty())
  .route({
    summary:
      "Set a property's payment gateways, eBarimt config and optional accounts for payments without a receipt",
  })
  .input(
    z.object({
      propertyId: Id,
      gatewayIds: GatewayIds,
      noReceiptGatewayIds: GatewayIds.optional(),
      ebarimtId: Id.nullable(),
    }),
  )
  .output(Choice)
  .handler(async ({ input, context: { member } }) => {
    const alternates = input.noReceiptGatewayIds ?? [];
    const requested = [...input.gatewayIds, ...alternates];

    const [gateways, configs] = await Promise.all([
      requested.length ? activeGateways(member.orgId) : [],
      input.ebarimtId ? ebarimtConfigs(member.orgId) : [],
    ]);

    const gone = requested.find((id) => !gateways.some((gateway) => gateway.id === id));

    if (gone) {
      throw fail('NO_GATEWAY', 'erxes has no such gateway turned on', { gatewayId: gone });
    }

    const kinds = gateways
      .filter((gateway) => alternates.includes(gateway.id))
      .map((gateway) => gateway.key);

    if (new Set(kinds).size !== alternates.length) {
      throw fail('DUPLICATE_GATEWAY_KIND', 'Pick one no-receipt account per gateway kind');
    }

    if (input.ebarimtId && !configs.some((config) => config.id === input.ebarimtId)) {
      throw fail('NO_EBARIMT', 'erxes has no such eBarimt config', { ebarimtId: input.ebarimtId });
    }

    return withOrg(member.orgId, async (tx) => {
      const before = await paymentChoiceOf(tx, input.propertyId, 'update');

      const changes = {
        paymentGatewayIds: input.gatewayIds,
        ebarimtId: input.ebarimtId,
        ...(input.noReceiptGatewayIds && { noReceiptGatewayIds: input.noReceiptGatewayIds }),
      };

      const [saved] = await tx
        .update(properties)
        .set(changes)
        .where(eq(properties.id, input.propertyId))
        .returning({ name: properties.name, ...paymentChoiceColumns });

      const { name, ...after } = found(saved, 'property');

      await recordAudit(tx, {
        orgId: member.orgId,
        userId: member.userId,
        action: 'pms.property.payments_changed',
        targetType: 'property',
        targetId: input.propertyId,
        targetLabel: name,
        changes: { before, after },
      });

      await publishChange(tx, member, {
        entityType: 'property',
        entityId: input.propertyId,
        summary: summary("{{name}}'s payments were changed", { name }),
        changes,
      });

      return {
        gatewayIds: after.paymentGatewayIds,
        noReceiptGatewayIds: after.noReceiptGatewayIds,
        ebarimtId: after.ebarimtId,
      };
    });
  });

export const propertyPaymentProcedures = { payments, setPayments };
