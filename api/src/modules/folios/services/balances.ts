import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { folioItems, folioPayments, folios } from '#/db/schema/folios.ts';
import type { FolioRow } from '../models/model.ts';

export const Totals = z.object({
  charges: z.int(),
  paid: z.int(),
  refunded: z.int(),
  balance: z.int(),
});

export type Totals = z.infer<typeof Totals>;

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
