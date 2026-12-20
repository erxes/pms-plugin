import type { PluginMember } from '@erxes/plugin-sdk';
import type { Actor } from '#/lib/actors.ts';
import { and, eq, getTableColumns, inArray, isNull, like, or, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import type { Tx } from '#/db/client.ts';
import { folioItems, folioPayments, folios } from '#/db/schema/folios.ts';
import type { PriceSnapshot } from '#/db/schema/reservations.ts';
import { taxOn } from '#/modules/rates/utils/pricing.ts';
import { nextNumber } from '#/modules/settings/procedures/settings.ts';
import { fail, found } from '#/lib/errors.ts';

const { orgId, ...columns } = getTableColumns(folios);
const { orgId: _itemOrg, ...itemFields } = getTableColumns(folioItems);
const { orgId: _paymentOrg, ...paymentFields } = getTableColumns(folioPayments);

export const folioColumns = columns;
export const itemColumns = itemFields;
export const paymentColumns = paymentFields;

export type FolioRow = Omit<typeof folios.$inferSelect, 'orgId'>;

export type FolioPaymentRow = Omit<typeof folioPayments.$inferSelect, 'orgId'>;

type ItemRow = Omit<typeof folioItems.$inferSelect, 'orgId'>;

export const Folio = createSelectSchema(folios).omit({ orgId: true });
export const FolioItem = createSelectSchema(folioItems).omit({ orgId: true });
export const FolioPayment = createSelectSchema(folioPayments).omit({ orgId: true });

/**
 * The `sourceType` of the charges the system posts, which the UI names in the member's language.
 * Members can't post with them.
 */
export const SYSTEM_SOURCES = {
  roomNight: 'room_night',
  discount: 'discount',
  cancellationFee: 'cancellation_fee',
  noShowFee: 'no_show_fee',
  earlyDepartureFee: 'early_departure_fee',
  shorteningFee: 'shortening_fee',
  serviceOrder: 'service_order',
  checkLine: 'check_line',
} as const;

export const lockFolio = async (tx: Tx, id: string) =>
  found((await tx.select(columns).from(folios).where(eq(folios.id, id)).for('update'))[0], 'folio');

export const loadFolio = async (tx: Tx, id: string) =>
  found((await tx.select(columns).from(folios).where(eq(folios.id, id)))[0], 'folio');

export const loadPayment = async (tx: Tx, id: string) =>
  found(
    (await tx.select(paymentFields).from(folioPayments).where(eq(folioPayments.id, id)))[0],
    'payment',
  );

/** The stay's main folio, which holds whatever no split folio takes. */
export const folioOfReservation = async (tx: Tx, reservationId: string) =>
  found(
    (
      await tx
        .select(columns)
        .from(folios)
        .where(and(eq(folios.reservationId, reservationId), isNull(folios.name)))
        .for('update')
    )[0],
    'folio',
  );

export const assertOpen = (folio: FolioRow) => {
  if (folio.status === 'closed') {
    throw fail('FOLIO_CLOSED', `Folio ${folio.number} is closed`);
  }
};

/** Opens a personal, group or walk-in folio. */
export const openFolio = async (
  tx: Tx,
  member: PluginMember,
  owner: { propertyId: string; currency: string },
  reservationId: string | null,
  groupId: string | null = null,
) => {
  const [saved] = await tx
    .insert(folios)
    .values({
      orgId: member.orgId,
      number: await nextNumber(tx, owner.propertyId, 'folio'),
      propertyId: owner.propertyId,
      reservationId,
      groupId,
      currency: owner.currency,
    })
    .returning(columns);

  return found(saved, 'folio');
};

export type Charge = Pick<
  ItemRow,
  'kind' | 'description' | 'serviceDate' | 'unitPrice' | 'amount'
> &
  Partial<
    Pick<
      ItemRow,
      | 'quantity'
      | 'taxAmount'
      | 'productId'
      | 'sourceType'
      | 'sourceId'
      | 'stockOutletId'
      | 'stockBranchId'
      | 'stockDepartmentId'
    >
  >;

export const postItems = async (tx: Tx, member: Actor, folio: FolioRow, charges: Charge[]) => {
  if (!charges.length) return [];

  assertOpen(folio);

  return tx
    .insert(folioItems)
    .values(
      charges.map((charge) => ({
        ...charge,
        orgId: member.orgId,
        folioId: folio.id,
        createdBy: member.userId,
      })),
    )
    .returning(itemFields);
};

export interface NightsToPost {
  reservationId: string;
  price: PriceSnapshot;
  from?: string;
  productId: string | null;
  withDiscount: boolean;
}

export const roomCharges = ({
  reservationId,
  price,
  from,
  productId,
  withDiscount,
}: NightsToPost) => {
  const gross = (amount: number, tax: number) => (price.taxIncluded ? amount : amount + tax);

  const nights: Charge[] = price.nights
    .filter((night) => from === undefined || night.date >= from)
    .map((night) => ({
      kind: 'room',
      description: `Room night, ${price.ratePlanName}`,
      serviceDate: night.date,
      unitPrice: night.price,
      taxAmount: night.tax,
      amount: gross(night.price, night.tax),
      productId,
      sourceType: SYSTEM_SOURCES.roomNight,
      sourceId: `${reservationId}:${night.date}`,
    }));

  return withDiscount ? [...nights, ...discountCharge(reservationId, price)] : nights;
};

/** The reservation's discount as a folio line, or nothing when it has none. */
export const discountCharge = (reservationId: string, price: PriceSnapshot): Charge[] => {
  const first = price.nights[0]?.date;

  if (!price.discount || first === undefined) return [];

  const tax = taxOn(price.discount, price.taxPercent, price.taxIncluded);

  return [
    {
      kind: 'discount',
      description: 'Discount',
      sourceType: SYSTEM_SOURCES.discount,
      sourceId: reservationId,
      serviceDate: first,
      unitPrice: -price.discount,
      taxAmount: -tax,
      amount: -(price.taxIncluded ? price.discount : price.discount + tax),
    },
  ];
};

export const voidItems = async (
  tx: Tx,
  member: PluginMember,
  voiding: { itemIds: string[]; reason: string },
) => {
  return tx
    .update(folioItems)
    .set({ voidedAt: new Date(), voidedBy: member.userId, voidReason: voiding.reason })
    .where(and(inArray(folioItems.id, voiding.itemIds), isNull(folioItems.voidedAt)))
    .returning(itemFields);
};

/** A reservation's room-night lines from `from` on, on whichever folio they now sit. */
export const roomNightsFrom = (tx: Tx, reservationId: string, from: string) =>
  tx
    .select({ id: folioItems.id, folioId: folioItems.folioId })
    .from(folioItems)
    .where(
      and(
        eq(folioItems.sourceType, SYSTEM_SOURCES.roomNight),
        like(folioItems.sourceId, `${reservationId}:%`),
        isNull(folioItems.voidedAt),
        sql`${folioItems.serviceDate} >= ${from}`,
      ),
    );

/** A reservation's live discount lines. One posted before lines named the reservation sits on its folio. */
export const discountLines = (tx: Tx, reservationId: string, folioId: string) =>
  tx
    .select({ id: folioItems.id, folioId: folioItems.folioId })
    .from(folioItems)
    .where(
      and(
        eq(folioItems.sourceType, SYSTEM_SOURCES.discount),
        isNull(folioItems.voidedAt),
        or(
          eq(folioItems.sourceId, reservationId),
          and(isNull(folioItems.sourceId), eq(folioItems.folioId, folioId)),
        ),
      ),
    );
