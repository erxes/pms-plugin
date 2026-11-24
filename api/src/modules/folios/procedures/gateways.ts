import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { Id } from '#/lib/validation.ts';
import { callsCore } from '#/orpc.ts';
import { activeGateways, Gateway, offeredOf, paymentChoiceOf } from '../services/gateways.ts';

/**
 * Core's active gateways for a property's invoices. `offered`: the property picked it; the
 * offered ones come first in the property's order. None offered: any of them, or core's default.
 */
const gateways = callsCore(PERMISSIONS.view)
  .input(z.object({ propertyId: Id }))
  .output(z.array(Gateway.extend({ offered: z.boolean() })))
  .handler(async ({ input, context: { member } }) => {
    const choice = await withOrg(member.orgId, (tx) => paymentChoiceOf(tx, input.propertyId));
    const live = await activeGateways(member.orgId);
    const offered = offeredOf(choice, live);

    const rank = (id: string) => {
      const at = offered.indexOf(id);

      return at === -1 ? offered.length : at;
    };

    return live
      .map((gateway) => ({ ...gateway, offered: offered.includes(gateway.id) }))
      .toSorted((a, b) => rank(a.id) - rank(b.id));
  });

export const gatewayProcedures = { gateways };
