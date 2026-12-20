import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { folioItems, folioPayments, folios } from '#/db/schema/folios.ts';
import { filled } from '#/lib/sentences.ts';
import type { FolioReason } from '#/manifest/summaries.ts';
import { queueFolio } from '#/modules/accounting/queue.ts';
import type { FolioRow } from '../models/model.ts';

export const Totals = z.object({
  charges: z.int(),
  paid: z.int(),
  refunded: z.int(),
  balance: z.int(),
});

export type Totals = z.infer<typeof Totals>;

export const totalsOf = async (tx: Tx, folioIds: string[]) => {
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

  const chargesOf = new Map(charged.map((row) => [row.folioId, row.charges]));
  const settledOf = new Map(settled.map((row) => [row.folioId, row]));

  return new Map<string, Totals>(
    folioIds.map((id) => {
      const charges = chargesOf.get(id) ?? 0;
      const { paid, refunded } = settledOf.get(id) ?? { paid: 0, refunded: 0 };

      return [id, { charges, paid, refunded, balance: charges - paid + refunded }];
    }),
  );
};

const NOTHING: Totals = { charges: 0, paid: 0, refunded: 0, balance: 0 };

export const totalOf = async (tx: Tx, folioId: string) =>
  (await totalsOf(tx, [folioId])).get(folioId) ?? NOTHING;

/** Folios with their totals, in the order given. */
export const withTotals = async <T extends { id: string }>(tx: Tx, rows: T[]) => {
  const totals = await totalsOf(
    tx,
    rows.map((row) => row.id),
  );

  return rows.map((row) => ({ ...row, totals: totals.get(row.id) ?? NOTHING }));
};

/**
 * What each stay owes, by reservation id: its personal and split folios together. A stay
 * with no folio is left out.
 */
export const stayBalancesOf = async (tx: Tx, reservationIds: string[]) => {
  const balances = new Map<string, number>();

  if (!reservationIds.length) return balances;

  const rows = await tx
    .select({ id: folios.id, reservationId: folios.reservationId })
    .from(folios)
    .where(inArray(folios.reservationId, reservationIds));

  const totals = await totalsOf(
    tx,
    rows.map((folio) => folio.id),
  );

  for (const { id, reservationId } of rows) {
    if (reservationId)
      balances.set(
        reservationId,
        (balances.get(reservationId) ?? 0) + (totals.get(id)?.balance ?? 0),
      );
  }

  return balances;
};

export const balanceChanged = async (
  tx: Tx,
  folio: FolioRow,
  change: { orgId: string; reason: FolioReason; actorUserId: string | null; dedupeKey?: string },
) => {
  const totals = await totalOf(tx, folio.id);

  await queueFolio(tx, change.orgId, folio);

  await publishEvent(tx, {
    orgId: change.orgId,
    propertyId: folio.propertyId,
    type: 'pms.folio.balance_changed',
    entityType: 'folio',
    entityId: folio.id,
    payload: {
      folioId: folio.id,
      number: folio.number,
      reservationId: folio.reservationId,
      currency: folio.currency,
      reason: filled(change.reason.text, change.reason.values),
      ...totals,
    },
    summary: {
      text: `Folio {{folio}}: ${change.reason.text}`,
      values: { ...change.reason.values, folio: folio.number },
    },
    actorUserId: change.actorUserId,
    dedupeKey: change.dedupeKey,
  });

  return totals;
};

export const closeIfSettled = async (tx: Tx, folio: FolioRow, closedBy: string | null) => {
  if (folio.status === 'closed' || (await totalOf(tx, folio.id)).balance !== 0) return;

  await tx
    .update(folios)
    .set({ status: 'closed', closedAt: new Date(), closedBy })
    .where(eq(folios.id, folio.id));
};
