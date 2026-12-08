import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { FOLIO_PAYMENT_METHODS } from '#/db/schema/folios.ts';
import { drawerMovements, drawerShifts } from '#/db/schema/shifts.ts';

const Totals = z.array(
  z.object({
    method: z.enum(FOLIO_PAYMENT_METHODS),
    currency: z.string().nullable(),
    amount: z.int(),
  }),
);

/** A shift with its drawer's name, what it took per method, and the cash the drawer should hold. */
export const Shift = createSelectSchema(drawerShifts)
  .omit({ orgId: true, createdAt: true, updatedAt: true })
  .extend({
    drawerName: z.string(),
    totals: Totals,
    expectedCash: z.int(),
    overdue: z.boolean(),
  });

/** A payment, refund or cash move on a shift; a payment's carries the folio it was taken on. */
export const Movement = createSelectSchema(drawerMovements)
  .omit({ orgId: true, shiftId: true, updatedAt: true })
  .extend({ folioId: z.string().nullable() });
