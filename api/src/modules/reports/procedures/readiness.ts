import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { Id } from '#/lib/validation.ts';
import { reads } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { Readiness, readinessOf } from '../queries/readiness.ts';

/** The overview's setup check: what a property lacks before its first booking. */
export const readiness = reads(PERMISSIONS.view)
  .use(inProperty())
  .route({
    summary:
      "Whether a property can take a booking tonight: each active room type's sellable rooms and price",
  })
  .input(z.object({ propertyId: Id }))
  .output(Readiness)
  .handler(async ({ input, context: { tx } }) => {
    const { today } = await rulesFor(tx, await loadProperty(tx, input.propertyId));

    return readinessOf(tx, input.propertyId, today);
  });
