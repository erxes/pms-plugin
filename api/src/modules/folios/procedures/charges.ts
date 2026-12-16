import type { Product } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { folioItems } from '#/db/schema/folios.ts';
import { callsCore, writes } from '#/orpc.ts';
import { loadProperty, type Rules, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { taxOn } from '#/modules/rates/utils/pricing.ts';
import { Day, hasDecimals, Id, MAX_MONEY, Money, Short } from '#/lib/validation.ts';
import { getProduct, markUsed, productPriceIn } from '#/modules/sync/core-products.ts';
import {
  assertOpen,
  FolioItem,
  itemColumns,
  lockFolio,
  postItems,
  SYSTEM_SOURCES,
  voidItems,
} from '../models/model.ts';
import type { FolioRow } from '../models/model.ts';
import { balanceChanged } from '../services/balances.ts';
import { fail, found } from '#/lib/errors.ts';
import { assertDayOpen } from '#/modules/days/services/close.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { assertWithinLimit } from '#/modules/approvals/services/gate.ts';

const Quantity = z.number().positive().max(1_000_000).refine(hasDecimals(3), 'at most 3 decimals');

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

const ChargeInput = Within.extend({
  folioId: Id,
  kind: z.enum(['service', 'fee']).default('service'),
  productId: Id.nullable().default(null),
  description: Short.min(1).optional(),
  unitPrice: Money.optional(),
  quantity: Quantity.default(1),
  serviceDate: Day.optional(),
  sourceType: Short.min(1)
    .refine(
      (source) => !Object.values(SYSTEM_SOURCES).some((system) => system === source),
      'is one the system posts with',
    )
    .nullable()
    .default(null),
  sourceId: Short.min(1).nullable().default(null),
});

type ChargeInput = z.infer<typeof ChargeInput>;

const lineOf = (input: ChargeInput, product: Product | null) => {
  const { unitPrice, description = product?.name, ...line } = input;

  if (line.kind === 'service' && !product && !(line.sourceType && line.sourceId)) {
    throw fail('PRODUCT_REQUIRED', 'Pick the product this charge is for');
  }

  if (!description) throw fail('DESCRIPTION_REQUIRED', 'Describe the charge');

  if (unitPrice !== undefined) return { ...line, description, priceIn: () => unitPrice };

  if (!product) throw fail('PRICE_REQUIRED', 'Enter a price');

  return {
    ...line,
    description,
    priceIn: (folio: FolioRow) => productPriceIn(folio.currency, product),
  };
};

type ChargeLine = ReturnType<typeof lineOf>;

/** A line's amount at the property's tax: on top of the price, or in it. */
export const priced = (
  rules: Pick<Rules, 'taxPercent' | 'taxIncluded'>,
  quantity: number,
  unitPrice: number,
) => {
  const net = Math.round(quantity * unitPrice);

  if (net > MAX_MONEY) {
    throw fail('AMOUNT_TOO_LARGE', 'That quantity at that price is more than a line can hold', {
      max: MAX_MONEY,
    });
  }

  const taxAmount = taxOn(net, rules.taxPercent, rules.taxIncluded);

  return {
    quantity,
    unitPrice,
    taxAmount,
    amount: rules.taxIncluded ? net : net + taxAmount,
  };
};

/** Posts one charge; one with a source posts once, so posting it again returns the first. */
export const postCharge = async (tx: Tx, member: PluginMember, line: ChargeLine) => {
  const { folioId, quantity, priceIn, ...charge } = line;
  const folio = await lockFolio(tx, folioId);

  if (charge.sourceType && charge.sourceId) {
    const [posted] = await tx
      .select(itemColumns)
      .from(folioItems)
      .where(
        and(
          eq(folioItems.sourceType, charge.sourceType),
          eq(folioItems.sourceId, charge.sourceId),
          isNull(folioItems.voidedAt),
        ),
      );

    if (posted && posted.folioId !== folio.id) {
      throw fail('TAKEN', 'That source is already charged to another folio', { field: 'sourceId' });
    }

    if (posted) return posted;
  }

  const rules = await rulesFor(tx, await loadProperty(tx, folio.propertyId));

  const serviceDate = charge.serviceDate ?? rules.today;

  await assertDayOpen(tx, folio.propertyId, serviceDate);

  const [item] = await postItems(tx, member, folio, [
    { ...charge, ...priced(rules, quantity, priceIn(folio)), serviceDate },
  ]);

  await changed(tx, member, folio, `${charge.description} added`);

  return found(item, 'charge');
};

const addCharge = callsCore(PERMISSIONS.folioCharge)
  .use(ofRecord('folio', 'folioId'))
  .route({
    summary:
      'Post a service or fee charge to an open folio, priced from a core product or a minor-unit price',
  })
  .input(ChargeInput)
  .output(FolioItem)
  .handler(async ({ input, context: { member } }) => {
    const product = input.productId ? await getProduct(member.orgId, input.productId) : null;
    const line = lineOf(input, product);
    const item = await withOrg(member.orgId, (tx) => postCharge(tx, member, line));

    if (product) await markUsed(member.orgId, product);

    return item;
  });

export const AdjustInput = Within.extend({
  folioId: Id,
  kind: z.enum(['adjustment', 'discount']).default('adjustment'),
  description: Short.min(1),
  amount: z
    .int()
    .min(-1_000_000_000_00)
    .max(1_000_000_000_00)
    .refine((value) => value !== 0, 'not zero'),
});

type AdjustInput = z.infer<typeof AdjustInput>;

/** The signed amount an adjustment posts: a discount always lowers the balance. */
export const adjustmentOf = (input: Pick<AdjustInput, 'kind' | 'amount'>) =>
  input.kind === 'discount' ? -Math.abs(input.amount) : input.amount;

/** Posts an adjustment line; `approved` skips the approval limit, as approving one does. */
export const postAdjustment = async (
  tx: Tx,
  member: PluginMember,
  input: AdjustInput,
  approved = false,
) => {
  const folio = await lockFolio(tx, input.folioId);
  const { today } = await rulesFor(tx, await loadProperty(tx, folio.propertyId));
  const amount = adjustmentOf(input);

  if (!approved && amount < 0) await assertWithinLimit(tx, folio.propertyId, -amount);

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

  return found(item, 'charge');
};

const adjust = writes(PERMISSIONS.folioAdjust)
  .use(ofRecord('folio', 'folioId'))
  .route({
    summary:
      'Post an adjustment or discount line to a folio; amount in minor units, a discount always lowers it. One lowering it by more than the approval limit is APPROVAL_REQUIRED.',
  })
  .input(AdjustInput)
  .output(FolioItem)
  .handler(({ input, context: { tx, member } }) => postAdjustment(tx, member, input));

export const loadItem = async (tx: Tx, id: string) =>
  found((await tx.select(itemColumns).from(folioItems).where(eq(folioItems.id, id)))[0], 'charge');

/**
 * A line with the folio it is on, locked. The line is read again under the lock: a transfer
 * that ran meanwhile has moved it, and its change belongs to the other folio.
 */
const lockedItem = async (tx: Tx, id: string) => {
  const folio = await lockFolio(tx, (await loadItem(tx, id)).folioId);
  const item = await loadItem(tx, id);

  if (item.folioId !== folio.id) {
    throw fail('NOT_MOVABLE', 'This charge was moved to another folio just now');
  }

  return { item, folio };
};

export const VoidInput = Within.extend({ itemId: Id, reason: Short.min(1) });

/** Voids one charge line; `approved` skips the approval limit, as approving one does. */
export const voidCharge = async (
  tx: Tx,
  member: PluginMember,
  input: z.infer<typeof VoidInput>,
  approved = false,
) => {
  const { item, folio } = await lockedItem(tx, input.itemId);

  assertOpen(folio);

  if (item.voidedAt) return item;

  if (!approved && item.amount > 0) await assertWithinLimit(tx, folio.propertyId, item.amount);

  await assertDayOpen(tx, folio.propertyId, item.serviceDate);

  const [voided] = await voidItems(tx, member, { itemIds: [item.id], reason: input.reason });

  await changed(tx, member, folio, `${item.description} voided`);
  await audit(tx, member, {
    folio,
    action: 'pms.folio.item_voided',
    changes: { itemId: item.id, amount: item.amount, reason: input.reason },
  });

  return found(voided, 'charge');
};

const voidItem = writes(PERMISSIONS.folioAdjust)
  .use(ofRecord('folioItem', 'itemId'))
  .route({
    summary:
      'Void one charge line on an open folio with a reason, removing it from the balance. One above the approval limit is APPROVAL_REQUIRED.',
  })
  .input(VoidInput)
  .output(FolioItem)
  .handler(({ input, context: { tx, member } }) => voidCharge(tx, member, input));

const transfer = writes(PERMISSIONS.folioAdjust)
  .use(ofRecord('folioItem', 'itemId'))
  .route({
    summary: 'Move one charge line to another open folio of the same property in the same currency',
  })
  .input(Within.extend({ itemId: Id, toFolioId: Id }))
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

    return found(moved, 'charge');
  });

export const chargeProcedures = { addCharge, adjust, voidItem, transfer };
