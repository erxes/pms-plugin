import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { callsCore } from '#/orpc.ts';
import { settingsOf } from '#/modules/settings/procedures/settings.ts';

/**
 * A gateway connected and turned on in core. `integrationName` is what guests know it as
 * (`QPay`), `pays` how they pay (`bank-qr`, `card`). `offered`: the desk asks for payments
 * through it, as PMS settings pick it.
 */
const Gateway = z.object({
  id: z.string(),
  key: z.string(),
  name: z.string(),
  integrationName: z.string(),
  pays: z.string(),
  offered: z.boolean(),
});

/** Core's active gateways, the offered ones first in the order settings keep them. */
const gateways = callsCore(PERMISSIONS.view)
  .output(z.array(Gateway))
  .handler(async ({ context: { member } }) => {
    const [connected, { paymentGatewayIds }] = await Promise.all([
      core.forOrg(member.orgId).payments.gateways(),
      withOrg(member.orgId, (tx) => settingsOf(tx, member.orgId)),
    ]);

    const rank = (id: string) => {
      const at = paymentGatewayIds.indexOf(id);

      return at === -1 ? paymentGatewayIds.length : at;
    };

    return connected.data
      .filter((gateway) => gateway.status === 'active')
      .map((gateway) =>
        Gateway.parse({ ...gateway, offered: paymentGatewayIds.includes(gateway.id) }),
      )
      .toSorted((a, b) => rank(a.id) - rank(b.id));
  });

export const gatewayProcedures = { gateways };
