import { z } from 'zod';
import { Id } from '#/lib/validation.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { TILL_READS } from '#/modules/restaurant/rules/access.ts';
import { reads } from '#/orpc.ts';
import { Settings, settingsFor } from '../services/settings.ts';

const Till = Settings.pick({ paymentMethods: true, cashShifts: true, cashCurrencies: true });

/** The few settings a till needs, for a cashier who may not read the rest. */
export const till = reads(TILL_READS)
  .use(inProperty())
  .route({
    summary:
      "Get what a property's tills go by: payment methods, whether it keeps cash shifts, and foreign cash",
  })
  .input(z.object({ propertyId: Id }))
  .output(Till)
  .handler(async ({ input, context: { tx } }) =>
    Till.parse(await settingsFor(tx, input.propertyId)),
  );
