import { z } from 'zod';

const Ref = z.object({ ref: z.string() });
const Input = z.record(z.string(), z.unknown());
const Item = Ref.extend({ input: Input });

const Reservation = Ref.extend({
  roomTypeRef: z.string(),
  roomRef: z.string().nullable(),
  archived: z.boolean().default(false),
  guestRef: z.string().nullable().default(null),
  history: z
    .array(
      z.object({
        key: z.string(),
        type: z.enum(['created', 'updated', 'confirmed', 'cancelled']),
        summary: z.string(),
        occurredAt: z.string(),
      }),
    )
    .default([]),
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
  rooms: z.array(Item.extend({ roomTypeRef: z.string(), remove: z.boolean().default(false) })),
  ratePlan: Item,
  rates: z.array(z.object({ roomTypeRef: z.string(), amount: z.number() })),
  reservations: z.array(Reservation),
  guests: z.array(Item).default([]),
  menu: z
    .object({
      outlet: Item,
      categories: z.array(Ref.extend({ parentRef: z.string().nullable(), name: z.string() })),
      items: z.array(Item.extend({ categoryRef: z.string().nullable() })),
    })
    .nullable()
    .default(null),
  unmatchedPaidSalesInvoices: z.number().optional(),
});
