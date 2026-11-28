import { z } from 'zod';

const Ref = z.object({ ref: z.string() });
const Input = z.record(z.string(), z.unknown());
const Item = Ref.extend({ input: Input });

const Reservation = Ref.extend({
  roomTypeRef: z.string(),
  roomRef: z.string().nullable(),
  input: z.looseObject({
    createdAt: z.string(),
    status: z.string(),
    charges: z.array(Input),
    payments: z.array(Input),
  }),
});

export type PlannedReservation = z.infer<typeof Reservation>;

export const Plan = z.object({
  workspace: z.string(),
  property: Item,
  roomTypes: z.array(Item),
  rooms: z.array(Item.extend({ roomTypeRef: z.string() })),
  ratePlan: Item,
  rates: z.array(z.object({ roomTypeRef: z.string(), amount: z.number() })),
  reservations: z.array(Reservation),
  unmatchedPaidSalesInvoices: z.number().optional(),
});
