import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { guestOrders } from '#/db/schema/guestOrders.ts';
import { checkLines } from '#/db/schema/checks.ts';
import { lockFolio } from '#/modules/folios/models/model.ts';
import { closeIfSettled, totalOf } from '#/modules/folios/services/balances.ts';
import { websiteMember } from '#/modules/website/middleware/site.ts';
import { openCheck } from './openCheck.ts';
import { closeOn } from './settle.ts';

/**
 * A paid order becomes a check at its table: its dishes go straight to the kitchen and its
 * charges onto the folio the guest paid, which they settle.
 */
const fulfil = async (tx: Tx, member: PluginMember, order: typeof guestOrders.$inferSelect) => {
  const checkId = await openCheck(tx, member, {
    outletId: order.outletId,
    tableId: order.tableId,
    covers: null,
    paid: true,
  });

  const now = new Date();

  await tx.insert(checkLines).values(
    order.lines.map((line) => ({
      orgId: order.orgId,
      checkId,
      itemId: line.itemId,
      productId: line.productId,
      name: line.name,
      quantity: line.quantity,
      unitPrice: line.unitPrice,
      note: line.note,
      status: 'sent' as const,
      sentAt: now,
    })),
  );

  const folio = await lockFolio(tx, order.folioId);

  await closeOn(tx, member, checkId, folio);
  // The guest paid first, so the charges settle the folio.
  await closeIfSettled(tx, folio, member.userId);
  await tx
    .update(guestOrders)
    .set({ status: 'paid', paidAt: now, checkId })
    .where(eq(guestOrders.id, order.id));
};

/**
 * Once its folio has what the order costs, a pending guest order is fulfilled, even after its
 * invoice's time ran out: the guest paid.
 */
export const fulfilPaidOrder = (orgId: string, folioId: string) =>
  withOrg(orgId, async (tx) => {
    const [order] = await tx
      .select()
      .from(guestOrders)
      .where(and(eq(guestOrders.folioId, folioId), eq(guestOrders.status, 'pending')))
      .for('update');

    if (!order || (await totalOf(tx, folioId)).paid < order.total) return;

    await fulfil(tx, websiteMember(orgId), order);
  });
