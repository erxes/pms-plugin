import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { folioItems } from '#/db/schema/folios.ts';
import { writes } from '#/orpc.ts';
import { loadProperty, rulesFor } from '../properties/properties.ts';
import { taxOn } from '../rates/quote.ts';
import { conflict, Day, found, Id, Money, Short } from '../shared.ts';
import {
  assertOpen,
  balanceChanged,
  FolioItem,
  type FolioRow,
  itemColumns,
  lockFolio,
  postItems,
  voidItems,
} from './model.ts';

const Quantity = z
  .number()
  .positive()
  .max(1_000_000)
  .refine((value) => Number.isInteger(Math.round(value * 1000)), 'at most 3 decimals');

const audit = (
  tx: Tx,
  member: PluginMember,
  entry: { folio: FolioRow; action: `pms.folio.${string}`; changes: Record<string, unknown> },
) =>
  recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: entry.action,
    targetType: 'folio',
    targetId: entry.folio.id,
    targetLabel: entry.folio.number,
    changes: entry.changes,
  });

const changed = (tx: Tx, member: PluginMember, folio: FolioRow, reason: string) =>
  balanceChanged(tx, folio, { orgId: member.orgId, reason, actorUserId: member.userId });

const addCharge = writes(PERMISSIONS.folioCharge)
  .input(
    z.object({
      folioId: Id,
      kind: z.enum(['service', 'fee']).default('service'),
      description: Short.min(1),
      quantity: Quantity.default(1),
      unitPrice: Money,
      serviceDate: Day.optional(),
      productId: Id.nullable().default(null),
      sourceType: Short.min(1).nullable().default(null),
      sourceId: Short.min(1).nullable().default(null),
    }),
  )
  .output(FolioItem)
  .handler(async ({ input: { folioId, quantity, ...charge }, context: { tx, member } }) => {
    const folio = await lockFolio(tx, folioId);

    if (charge.sourceType && charge.sourceId) {
      const [posted] = await tx
        .select(itemColumns)
        .from(folioItems)
        .where(
          and(
            eq(folioItems.sourceType, charge.sourceType),
            eq(folioItems.sourceId, charge.sourceId),
          ),
        );

      if (posted) return posted;
    }

    const rules = await rulesFor(tx, member, await loadProperty(tx, folio.propertyId));
    const net = Math.round(quantity * charge.unitPrice);
    const tax = taxOn(net, rules.taxPercent, rules.taxIncluded);

    const [item] = await postItems(tx, member, folio, [
      {
        ...charge,
        quantity,
        serviceDate: charge.serviceDate ?? rules.today,
        taxAmount: tax,
        amount: rules.taxIncluded ? net : net + tax,
      },
    ]);

    await changed(tx, member, folio, `${charge.description} added`);

    return found(item, 'The charge was not saved');
  });

const adjust = writes(PERMISSIONS.folioAdjust)
  .input(
    z.object({
      folioId: Id,
      kind: z.enum(['adjustment', 'discount']).default('adjustment'),
      description: Short.min(1),
      amount: z
        .int()
        .min(-1_000_000_000_00)
        .max(1_000_000_000_00)
        .refine((value) => value !== 0, 'not zero'),
    }),
  )
  .output(FolioItem)
  .handler(async ({ input, context: { tx, member } }) => {
    const folio = await lockFolio(tx, input.folioId);
    const { today } = await rulesFor(tx, member, await loadProperty(tx, folio.propertyId));
    const amount = input.kind === 'discount' ? -Math.abs(input.amount) : input.amount;

    const [item] = await postItems(tx, member, folio, [
      {
        kind: input.kind,
        description: input.description,
        serviceDate: today,
        unitPrice: amount,
        amount,
      },
    ]);

    await changed(tx, member, folio, `${input.description} (${input.kind})`);
    await audit(tx, member, {
      folio,
      action: 'pms.folio.adjusted',
      changes: { kind: input.kind, description: input.description, amount },
    });

    return found(item, 'The adjustment was not saved');
  });

const loadItem = async (tx: Tx, id: string) =>
  found(
    (await tx.select(itemColumns).from(folioItems).where(eq(folioItems.id, id)))[0],
    'No such charge',
  );

const voidItem = writes(PERMISSIONS.folioAdjust)
  .input(z.object({ itemId: Id, reason: Short.min(1) }))
  .output(FolioItem)
  .handler(async ({ input, context: { tx, member } }) => {
    const item = await loadItem(tx, input.itemId);
    const folio = await lockFolio(tx, item.folioId);

    assertOpen(folio);

    if (item.voidedAt) return item;

    const [voided] = await voidItems(tx, member, { itemIds: [item.id], reason: input.reason });

    await changed(tx, member, folio, `${item.description} voided`);
    await audit(tx, member, {
      folio,
      action: 'pms.folio.item_voided',
      changes: { itemId: item.id, amount: item.amount, reason: input.reason },
    });

    return found(voided, 'No such charge');
  });

const transfer = writes(PERMISSIONS.folioAdjust)
  .input(z.object({ itemId: Id, toFolioId: Id }))
  .output(FolioItem)
  .handler(async ({ input, context: { tx, member } }) => {
    const item = await loadItem(tx, input.itemId);
    const [first, second] = [item.folioId, input.toFolioId].toSorted();
    const locked = [await lockFolio(tx, first ?? ''), await lockFolio(tx, second ?? '')];

    const from = found(
      locked.find((folio) => folio.id === item.folioId),
      'No such folio',
    );

    const to = found(
      locked.find((folio) => folio.id === input.toFolioId),
      'No such folio',
    );

    assertOpen(from);
    assertOpen(to);

    if (from.id === to.id || item.voidedAt) throw conflict('This charge cannot be moved there');

    if (from.currency !== to.currency) throw conflict('The folios are in different currencies');

    const [moved] = await tx
      .update(folioItems)
      .set({ folioId: to.id })
      .where(eq(folioItems.id, item.id))
      .returning(itemColumns);

    await changed(tx, member, from, `${item.description} moved to ${to.number}`);
    await changed(tx, member, to, `${item.description} moved from ${from.number}`);
    await audit(tx, member, {
      folio: from,
      action: 'pms.folio.item_transferred',
      changes: { itemId: item.id, amount: item.amount, toFolioId: to.id },
    });

    return found(moved, 'No such charge');
  });

export const chargeProcedures = { addCharge, adjust, voidItem, transfer };
