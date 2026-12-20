import { randomUUID } from 'node:crypto';
import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, isNotNull, ne } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { CHARGE_ROUTES, folioItems, folios } from '#/db/schema/folios.ts';
import { writes } from '#/orpc.ts';
import { Id, Money, Short } from '#/lib/validation.ts';
import { fail, found } from '#/lib/errors.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { nextNumber } from '#/modules/settings/procedures/settings.ts';
import {
  assertOpen,
  Folio,
  folioColumns,
  FolioItem,
  type FolioRow,
  itemColumns,
  lockFolio,
  SYSTEM_SOURCES,
} from '../models/model.ts';
import { audit, changed, chargeDoc, loadItem } from './charges.ts';
import { touchDoc } from '#/modules/stock/documents.ts';

import { lockReservation } from '#/modules/reservations/models/model.ts';
import { folioReason } from '#/manifest/summaries.ts';
import { lineChanged } from '../services/reasons.ts';

// Checkout locks reservations before discovering their folios. Take the same lock before
// adding a folio or changing the route owner, even when the caller names a split.
const lockSplitOwner = async (tx: Tx, id: string) => {
  const [owner] = await tx
    .select({ reservationId: folios.reservationId })
    .from(folios)
    .where(eq(folios.id, id));

  if (owner?.reservationId) await lockReservation(tx, owner.reservationId);

  return lockFolio(tx, id);
};

const Routes = z.array(z.enum(CHARGE_ROUTES)).max(CHARGE_ROUTES.length);

/** A route goes to one split folio of a stay: the folio claiming it takes it from the others. */
const claim = async (tx: Tx, folio: FolioRow, routes: string[]) => {
  if (!routes.length || !folio.reservationId) return;

  const others = await tx
    .select(folioColumns)
    .from(folios)
    .where(
      and(
        eq(folios.reservationId, folio.reservationId),
        isNotNull(folios.name),
        ne(folios.id, folio.id),
      ),
    )
    .for('update');

  await Promise.all(
    others
      .filter((other) => other.routes.some((route) => routes.includes(route)))
      .map((other) =>
        tx
          .update(folios)
          .set({ routes: other.routes.filter((route) => !routes.includes(route)) })
          .where(eq(folios.id, other.id)),
      ),
  );
};

const openSplit = writes(PERMISSIONS.folioAdjust)
  .use(ofRecord('folio'))
  .route({
    summary:
      "Open another folio on a reservation's stay, named for its payer, optionally taking the charges of the given routes",
  })
  .input(
    Within.extend({
      id: Id,
      name: Short.min(1),
      payerId: Id.nullish(),
      routes: Routes.default([]),
    }),
  )
  .output(Folio)
  .handler(async ({ input, context: { tx, member } }) => {
    const stay = await lockSplitOwner(tx, input.id);

    if (!stay.reservationId) {
      throw fail('NOT_SPLITTABLE', 'Only a reservation folio can be split');
    }

    assertOpen(stay);

    const split = await openNamed(tx, member, stay, input);

    await claim(tx, split, split.routes);
    await audit(tx, member, {
      folio: split,
      action: 'pms.folio.split_opened',
      changes: { fromFolioId: stay.id, name: split.name, routes: split.routes },
    });

    return split;
  });

const openNamed = async (
  tx: Tx,
  member: PluginMember,
  stay: FolioRow,
  input: { name: string; payerId?: string | null; routes: FolioRow['routes'] },
) => {
  const [saved] = await tx
    .insert(folios)
    .values({
      orgId: member.orgId,
      number: await nextNumber(tx, stay.propertyId, 'folio'),
      propertyId: stay.propertyId,
      reservationId: stay.reservationId,
      currency: stay.currency,
      name: input.name,
      payerId: input.payerId ?? null,
      routes: [...new Set(input.routes)],
    })
    .returning(folioColumns);

  return found(saved, 'folio');
};

const updateSplit = writes(PERMISSIONS.folioAdjust)
  .use(ofRecord('folio'))
  .route({
    summary:
      'Rename a split folio, change its payer, or set which routes of charges it takes from the stay',
  })
  .input(
    Within.extend({
      id: Id,
      name: Short.min(1).optional(),
      payerId: Id.nullish(),
      routes: Routes.optional(),
    }),
  )
  .output(Folio)
  .handler(async ({ input, context: { tx, member } }) => {
    const folio = await lockSplitOwner(tx, input.id);

    if (folio.name === null) {
      throw fail('NOT_SPLITTABLE', "The stay's main folio takes what no split folio takes");
    }

    assertOpen(folio);

    const routes = input.routes ? [...new Set(input.routes)] : folio.routes;

    const [saved] = await tx
      .update(folios)
      .set({
        name: input.name ?? folio.name,
        payerId: input.payerId === undefined ? folio.payerId : input.payerId,
        routes,
      })
      .where(eq(folios.id, folio.id))
      .returning(folioColumns);

    const updated = found(saved, 'folio');

    await claim(tx, updated, routes);

    if (updated.payerId !== folio.payerId)
      await changed(tx, member, updated, folioReason('Folio payer changed', {}));
    await audit(tx, member, {
      folio: updated,
      action: 'pms.folio.split_updated',
      changes: { name: updated.name, payerId: updated.payerId, routes },
    });

    return updated;
  });

const share = (value: number, part: number, whole: number) => Math.round((value * part) / whole);

/**
 * Splits `amount` off a line into a new line on `to`. A room night's part stays a room night of
 * the reservation, so shortening the stay still voids it; restaurant parts remain linked to their check.
 */
const movePart = async (
  tx: Tx,
  member: PluginMember,
  item: z.infer<typeof FolioItem>,
  move: { to: FolioRow; amount: number },
) => {
  const { amount, to } = move;
  const units = Math.round(item.quantity * 1000);
  const partUnits = share(units, amount, item.amount);

  if (partUnits <= 0 || partUnits >= units)
    throw fail('NOT_MOVABLE', 'The quantity cannot be divided at this precision');
  const quantity = partUnits / 1000;
  const remaining = (units - partUnits) / 1000;
  const taxAmount = share(item.taxAmount, amount, item.amount);

  const linked =
    item.sourceId !== null &&
    (item.sourceType === SYSTEM_SOURCES.roomNight ||
      item.sourceType === SYSTEM_SOURCES.checkLine ||
      item.sourceType === SYSTEM_SOURCES.discount);

  await tx
    .update(folioItems)
    .set({
      amount: item.amount - amount,
      quantity: remaining,
      taxAmount: item.taxAmount - taxAmount,
    })
    .where(eq(folioItems.id, item.id));

  const [part] = await tx
    .insert(folioItems)
    .values({
      orgId: member.orgId,
      folioId: to.id,
      kind: item.kind,
      description: item.description,
      serviceDate: item.serviceDate,
      quantity,
      unitPrice: item.unitPrice,
      taxAmount,
      amount,
      productId: item.productId,
      sourceType: linked ? item.sourceType : null,
      sourceId: linked ? `${item.sourceId}:part:${randomUUID()}` : null,
      stockOutletId: item.stockOutletId,
      stockBranchId: item.stockBranchId,
      stockDepartmentId: item.stockDepartmentId,
      createdBy: member.userId,
    })
    .returning(itemColumns);

  const moved = found(part, 'charge');

  // Goods split in two leave stock as two documents, the part's and what is left.
  if (item.stockOutletId) {
    await touchDoc(tx, chargeDoc(item.id));
    await touchDoc(tx, chargeDoc(moved.id));
  }

  return moved;
};

const transfer = writes(PERMISSIONS.folioAdjust)
  .use(ofRecord('folioItem', 'itemId'))
  .route({
    summary:
      'Move one charge line, or part of its amount in minor units, to another open folio of the same property in the same currency',
  })
  .input(
    Within.extend({
      itemId: Id,
      toFolioId: Id,
      amount: Money.min(1).optional(),
      expectedAmount: Money.optional(),
    }),
  )
  .output(FolioItem)
  .handler(async ({ input, context: { tx, member } }) => {
    const seen = await loadItem(tx, input.itemId);
    const [first, second] = [seen.folioId, input.toFolioId].toSorted();
    const locked = [await lockFolio(tx, first ?? ''), await lockFolio(tx, second ?? '')];
    // Read again under the locks: a void or another move may have run meanwhile.
    const item = await loadItem(tx, input.itemId);

    if (item.folioId !== seen.folioId) {
      throw fail('NOT_MOVABLE', 'This charge was moved to another folio just now');
    }

    const from = found(
      locked.find((folio) => folio.id === item.folioId),
      'folio',
    );

    const to = found(
      locked.find((folio) => folio.id === input.toFolioId),
      'folio',
    );

    if (to.propertyId !== from.propertyId) {
      throw fail('WRONG_PROPERTY', 'That folio is in another property', { field: 'toFolioId' });
    }

    assertOpen(from);
    assertOpen(to);

    if (from.id === to.id || item.voidedAt)
      throw fail('NOT_MOVABLE', 'This charge cannot be moved there');

    if (from.currency !== to.currency)
      throw fail('CURRENCIES_DIFFER', 'The folios are in different currencies');

    const amount = input.amount ?? item.amount;
    const whole = amount === item.amount;

    if (
      (input.amount !== undefined && input.expectedAmount === undefined) ||
      (input.expectedAmount !== undefined && item.amount !== input.expectedAmount)
    )
      throw fail('NOT_MOVABLE', 'Reload the charge before moving it');

    if (!whole && (item.amount <= 0 || amount > item.amount)) {
      throw fail('NOT_MOVABLE', 'Only part of a positive charge can be moved');
    }

    const moved = whole
      ? found(
          (
            await tx
              .update(folioItems)
              .set({ folioId: to.id })
              .where(eq(folioItems.id, item.id))
              .returning(itemColumns)
          )[0],
          'charge',
        )
      : await movePart(tx, member, item, { to, amount });

    await changed(tx, member, from, lineChanged(item, ' moved to {{to}}', { to: to.number }));
    await changed(tx, member, to, lineChanged(item, ' moved from {{from}}', { from: from.number }));
    await audit(tx, member, {
      folio: from,
      action: 'pms.folio.item_transferred',
      changes: { itemId: item.id, amount, toFolioId: to.id },
    });

    return moved;
  });

export const splitProcedures = { openSplit, updateSplit, transfer };
