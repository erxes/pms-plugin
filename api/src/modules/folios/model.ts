import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, getTableColumns, inArray, isNull, like, or, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { folioItems, folioPayments, folios } from '#/db/schema/folios.ts';
import type { PriceSnapshot } from '#/db/schema/reservations.ts';
import { taxOn } from '../rates/quote.ts';
import { nextNumber } from '../settings/settings.ts';
import { fail, found } from '#/errors.ts';

const { orgId, ...columns } = getTableColumns(folios);
const { orgId: _itemOrg, ...itemFields } = getTableColumns(folioItems);
const { orgId: _paymentOrg, ...paymentFields } = getTableColumns(folioPayments);

export const folioColumns = columns;
export const itemColumns = itemFields;
export const paymentColumns = paymentFields;

export type FolioRow = Omit<typeof folios.$inferSelect, 'orgId'>;

type ItemRow = Omit<typeof folioItems.$inferSelect, 'orgId'>;

export const Totals = z.object({
  charges: z.int(),
  paid: z.int(),
  refunded: z.int(),
  balance: z.int(),
});

export type Totals = z.infer<typeof Totals>;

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
} as const;

export const lockFolio = async (tx: Tx, id: string) =>
  found((await tx.select(columns).from(folios).where(eq(folios.id, id)).for('update'))[0], 'folio');

export const folioOfReservation = async (tx: Tx, reservationId: string) =>
  found(
    (
      await tx
        .select(columns)
        .from(folios)
        .where(eq(folios.reservationId, reservationId))
        .for('update')
    )[0],
    'folio',
  );

export const assertOpen = (folio: FolioRow) => {
  if (folio.status === 'closed') {
    throw fail('FOLIO_CLOSED', `Folio ${folio.number} is closed`);
  }
};

export interface FolioOwner {
  id: string;
  propertyId: string;
  currency: string;
}

export const openFolio = async (tx: Tx, member: PluginMember, reservation: FolioOwner) => {
  const [saved] = await tx
    .insert(folios)
    .values({
      orgId: member.orgId,
      number: await nextNumber(tx, member.orgId, 'folio'),
      propertyId: reservation.propertyId,
      reservationId: reservation.id,
      currency: reservation.currency,
    })
    .returning(columns);

  return found(saved, 'folio');
};

export const totalsOf = async (tx: Tx, folioIds: string[]) => {
  const totals = new Map<string, Totals>(
    folioIds.map((id) => [id, { charges: 0, paid: 0, refunded: 0, balance: 0 }]),
  );

  if (!folioIds.length) return totals;

  const charged = await tx
    .select({
      folioId: folioItems.folioId,
      charges: sql<number>`coalesce(sum(${folioItems.amount}), 0)::bigint`.mapWith(Number),
    })
    .from(folioItems)
    .where(and(inArray(folioItems.folioId, folioIds), isNull(folioItems.voidedAt)))
    .groupBy(folioItems.folioId);

  const settled = await tx
    .select({
      folioId: folioPayments.folioId,
      paid: sql<number>`coalesce(sum(${folioPayments.paidAmount}), 0)::bigint`.mapWith(Number),
      refunded: sql<number>`coalesce(sum(${folioPayments.refundedAmount}), 0)::bigint`.mapWith(
        Number,
      ),
    })
    .from(folioPayments)
    .where(inArray(folioPayments.folioId, folioIds))
    .groupBy(folioPayments.folioId);

  for (const row of charged) {
    totals.set(row.folioId, { charges: row.charges, paid: 0, refunded: 0, balance: row.charges });
  }

  for (const row of settled) {
    const charges = totals.get(row.folioId)?.charges ?? 0;

    totals.set(row.folioId, {
      charges,
      paid: row.paid,
      refunded: row.refunded,
      balance: charges - row.paid + row.refunded,
    });
  }

  return totals;
};

export const totalOf = async (tx: Tx, folioId: string) =>
  (await totalsOf(tx, [folioId])).get(folioId) ?? { charges: 0, paid: 0, refunded: 0, balance: 0 };

export const balanceChanged = async (
  tx: Tx,
  folio: FolioRow,
  change: { orgId: string; reason: string; actorUserId: string | null; dedupeKey?: string },
) => {
  const totals = await totalOf(tx, folio.id);

  await publishEvent(tx, {
    orgId: change.orgId,
    type: 'pms.folio.balance_changed',
    entityType: 'folio',
    entityId: folio.id,
    payload: {
      folioId: folio.id,
      number: folio.number,
      reservationId: folio.reservationId,
      currency: folio.currency,
      reason: change.reason,
      ...totals,
    },
    summary: `Folio ${folio.number}: ${change.reason}`,
    actorUserId: change.actorUserId,
    dedupeKey: change.dedupeKey,
  });

  return totals;
};

export const closeIfSettled = async (tx: Tx, member: PluginMember, folio: FolioRow) => {
  if (folio.status === 'closed' || (await totalOf(tx, folio.id)).balance !== 0) return;

  await tx
    .update(folios)
    .set({ status: 'closed', closedAt: new Date(), closedBy: member.userId })
    .where(eq(folios.id, folio.id));
};

export interface Charge {
  kind: ItemRow['kind'];
  description: string;
  serviceDate: string;
  quantity?: number;
  unitPrice: number;
  taxAmount?: number;
  amount: number;
  productId?: string | null;
  sourceType?: string | null;
  sourceId?: string | null;
}

export const postItems = async (
  tx: Tx,
  member: PluginMember,
  folio: FolioRow,
  charges: Charge[],
) => {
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
  if (!voiding.itemIds.length) return [];

  return tx
    .update(folioItems)
    .set({ voidedAt: new Date(), voidedBy: member.userId, voidReason: voiding.reason })
    .where(and(inArray(folioItems.id, voiding.itemIds), isNull(folioItems.voidedAt)))
    .returning(itemFields);
};

/** A reservation's room-night lines from `from` on, on whichever folio they now sit. */
export const roomNightsFrom = (tx: Tx, reservationId: string, from: string) =>
  tx
    .select({ id: folioItems.id })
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
    .select({ id: folioItems.id })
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
