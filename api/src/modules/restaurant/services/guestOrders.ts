import { randomUUID } from 'node:crypto';
import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { guestOrders } from '#/db/schema/guestOrders.ts';
import { checkLines } from '#/db/schema/checks.ts';
import { lockFolio } from '#/modules/folios/models/model.ts';
import { closeIfSettled, totalOf } from '#/modules/folios/services/balances.ts';
import { found } from '#/lib/errors.ts';
import { websiteMember } from '#/modules/website/middleware/site.ts';
import { openCheck } from './openCheck.ts';
import { closeOn } from './settle.ts';
import { touchDoc } from '#/modules/stock/documents.ts';
import { guestOrderDoc } from './stock.ts';

/**
 * A paid order becomes a check at its table: its dishes go straight to the kitchen and its
 * charges onto the folio the guest paid, which they settle.
 */
export const fulfilOrder = async (
  tx: Tx,
  member: PluginMember,
  order: typeof guestOrders.$inferSelect,
) => {
  const checkId = await openCheck(tx, member, {
    outletId: order.outletId,
    tableId: order.tableId,
    covers: null,
    paid: true,
  });

  const now = new Date();

  const lines = order.lines.map((line) => ({ ...line, id: randomUUID() }));
  await tx.insert(checkLines).values(
    lines.map(({ charge: _charge, ...line }) => ({
      ...line,
      orgId: order.orgId,
      checkId,
      status: 'sent' as const,
      sentAt: now,
      // Its goods leave where the order held them.
      branchId: order.branchId,
      departmentId: order.departmentId,
    })),
  );

  const folio = await lockFolio(tx, order.folioId);

  await closeOn(tx, member, checkId, folio, { lines });
  // The guest paid first, so the charges settle the folio.
  await closeIfSettled(tx, folio, member.userId);

  const [fulfilled] = await tx
    .update(guestOrders)
    .set({ status: 'paid', paidAt: order.total > 0 ? now : null, checkId })
    .where(eq(guestOrders.id, order.id))
    .returning();

  // The check takes the goods the order held for the guest: a sale made, so it counts.
  await touchDoc(tx, guestOrderDoc(order.id));

  return found(fulfilled, 'check');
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

    await fulfilOrder(tx, websiteMember(orgId), order);
  });
