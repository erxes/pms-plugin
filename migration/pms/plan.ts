import { z } from 'zod';

const Ref = z.object({ ref: z.string() });
const Input = z.record(z.string(), z.unknown());
const Item = Ref.extend({ input: Input });

/** A 3.x upload to copy into core files. */
export const Image = z.object({ key: z.string(), name: z.string(), contentType: z.string() });

/** A room type and its photos, main image first, for its core product. */
const RoomType = Item.extend({ images: z.array(Image).default([]) });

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
        /** Who did it in 3.x; the loader shows the matching member as the line's author. */
        author: z
          .object({ email: z.string().nullable(), name: z.string() })
          .nullable()
          .default(null),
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
  roomTypes: z.array(RoomType),
  rooms: z.array(
    Item.extend({
      roomTypeRef: z.string(),
      remove: z.boolean().default(false),
      /** Its 3.x product tags, kept as where the room is. */
      floor: z.string().nullable().default(null),
    }),
  ),
  ratePlan: Item,
  rates: z.array(z.object({ roomTypeRef: z.string(), amount: z.number() })),
  reservations: z.array(Reservation),
  guests: z.array(Item).default([]),
  /** Core tags of customers, companies and products. */
  tags: z
    .array(
      Ref.extend({
        type: z.enum(['customer', 'company', 'product']),
        name: z.string(),
        colorCode: z.string().optional(),
      }),
    )
    .default([]),
  /** One per restaurant: the outlet, its menu categories and its dishes. */
  menus: z
    .array(
      z.object({
        outlet: Item,
        categories: z.array(Ref.extend({ parentRef: z.string().nullable(), name: z.string() })),
        items: z.array(
          Item.extend({
            categoryRef: z.string().nullable(),
            image: Image.nullable().default(null),
          }),
        ),
      }),
    )
    .default([]),
  /** Goods sold on their own: core products in core categories. */
  goods: z
    .object({
      categories: z.array(Ref.extend({ name: z.string() })),
      items: z.array(
        Item.extend({
          categoryRef: z.string(),
          tagRefs: z.array(z.string()),
          image: Image.nullable(),
        }),
      ),
    })
    .nullable()
    .default(null),
  unmatchedPaidSalesInvoices: z.number().optional(),
});
