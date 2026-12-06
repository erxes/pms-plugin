import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { core } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { properties } from '#/db/schema/property.ts';
import { fail, found } from '#/lib/errors.ts';

// Core keeps the payment accounts and eBarimt configs; a property keeps only the ids it picked.
// What core no longer has is left out wherever a property's choice is read.

/**
 * A gateway connected and turned on in core. `integrationName` is what guests know it as
 * (`QPay`), `pays` how they pay (`bank-qr`, `card`).
 */
export const Gateway = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  integrationName: z.string(),
  pays: z.string(),
});

/** One of core's eBarimt configs; a turned-off one issues no receipts. */
export const EbarimtConfig = z.object({
  id: z.string(),
  name: z.string(),
  isDefault: z.boolean(),
  status: z.enum(['active', 'disabled']),
});

/** The property's pick: its gateways, the first shown first, and its eBarimt config. */
export interface PaymentChoice {
  paymentGatewayIds: string[];
  ebarimtId: string | null;
}

/** Core's active gateways, in core's order. */
export const activeGateways = async (orgId: string) => {
  const { data } = await core.forOrg(orgId).payments.gateways();

  return data.filter((gateway) => gateway.status === 'active').map((one) => Gateway.parse(one));
};

/** Core's eBarimt configs, the default first. */
export const ebarimtConfigs = async (orgId: string) => {
  const { data } = await core.forOrg(orgId).ebarimt.configs();

  return data.map((config) => EbarimtConfig.parse(config));
};

/**
 * The config core issues a property's receipts on: its own (`ebarimtId`), else the
 * organisation's default. None, or one that is off: core takes the money with no receipt.
 */
export const issuingConfigOf = async (orgId: string, ebarimtId: string | null) => {
  const configs = await ebarimtConfigs(orgId);

  const config =
    configs.find((each) => each.id === ebarimtId) ?? configs.find((each) => each.isDefault);

  return config?.status === 'active' ? config.id : null;
};

export const paymentChoiceOf = async (tx: Tx, propertyId: string): Promise<PaymentChoice> =>
  found(
    (
      await tx
        .select({
          paymentGatewayIds: properties.paymentGatewayIds,
          ebarimtId: properties.ebarimtId,
        })
        .from(properties)
        .where(eq(properties.id, propertyId))
    )[0],
    'property',
  );

/** The property's gateways core still has on, in the property's order. */
export const offeredOf = (choice: PaymentChoice, live: { id: string }[]) =>
  choice.paymentGatewayIds.filter((id) => live.some((gateway) => gateway.id === id));

/**
 * The gateway and eBarimt config an invoice for the property goes through. `picked`, the
 * desk's or guest's choice, must be one the property offers, or any active gateway when it
 * offers none. Without it: the property's first gateway, else none (core's default). Core is
 * asked only for what the choice names; call it with no transaction open.
 */
export const routeInvoice = async (orgId: string, choice: PaymentChoice, picked?: string) => {
  const [live, configs] = await Promise.all([
    picked || choice.paymentGatewayIds.length ? activeGateways(orgId) : [],
    choice.ebarimtId ? ebarimtConfigs(orgId) : [],
  ]);

  const offered = offeredOf(choice, live);
  const allowed = offered.length ? offered : live.map((gateway) => gateway.id);

  if (picked && !allowed.includes(picked)) {
    throw fail('GATEWAY_OFF', 'This property does not offer that gateway', { gatewayId: picked });
  }

  const ebarimtId = configs.find((config) => config.id === choice.ebarimtId)?.id;

  return { gatewayId: picked ?? offered[0], ebarimtId };
};
