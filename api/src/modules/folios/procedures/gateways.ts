import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { Id } from '#/lib/validation.ts';
import { readsCore } from '#/orpc.ts';
import { rightOrCheckPay } from '#/modules/access/checkFolio.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { activeGateways, Gateway, offeredOf, paymentChoiceOf } from '../services/gateways.ts';

/**
 * Core's active gateways for a property's invoices. `offered`: the property picked it; the
 * offered ones come first in the property's order. None offered: any of them, or core's default.
 */
const gateways = readsCore(rightOrCheckPay(PERMISSIONS.view))
  .use(inProperty())
  .route({
    summary:
      "List core's active payment gateways for a property, the ones it offers first and flagged",
  })
  .input(z.object({ propertyId: Id }))
  .output(z.array(Gateway.extend({ offered: z.boolean() })))
  .handler(async ({ input, context: { member } }) => {
    const choice = await withOrg(member.orgId, (tx) => paymentChoiceOf(tx, input.propertyId));
    const live = await activeGateways(member.orgId);
    const offered = offeredOf(choice.paymentGatewayIds, live);

    const rank = (id: string) => {
      const at = offered.indexOf(id);

      return at === -1 ? offered.length : at;
    };

    return live
      .map((gateway) => ({ ...gateway, offered: offered.includes(gateway.id) }))
      .toSorted((a, b) => rank(a.id) - rank(b.id));
  });

export const gatewayProcedures = { gateways };
