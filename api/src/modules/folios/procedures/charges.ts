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
import { isGoods } from '#/modules/sync/copies.ts';
import { outlets } from '#/db/schema/restaurant.ts';
import { touchDoc } from '#/modules/stock/documents.ts';
import type { StockDoc } from '#/modules/stock/lines.ts';
import { placeAt } from '#/modules/stock/places.ts';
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
import { type ChargeRoute, routed } from '../services/routing.ts';
import { fail, found } from '#/lib/errors.ts';
import { assertDayOpen } from '#/modules/days/services/close.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { takeOffWithinLimit } from '#/modules/approvals/services/gate.ts';
import { type FolioReason, folioReason } from '#/manifest/summaries.ts';
import { lineChanged } from '../services/reasons.ts';

/** A charge for goods is one core stock document: what it took from its outlet. */
export const chargeDoc = (itemId: string): StockDoc => ({ docType: 'folioCharge', docId: itemId });

const Quantity = z.number().positive().max(1_000_000).refine(hasDecimals(3), 'at most 3 decimals');

export const audit = (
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

export const changed = (tx: Tx, member: PluginMember, folio: FolioRow, reason: FolioReason) =>
  balanceChanged(tx, folio, { orgId: member.orgId, reason, actorUserId: member.userId });

const ChargeInput = Within.extend({
  folioId: Id,
  kind: z.enum(['service', 'fee', 'room']).default('service'),
  productId: Id.nullable().default(null),
  /** For goods: the outlet whose stock they came from (a minibar, a bar). */
  outletId: Id.nullable().default(null),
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
  const { unitPrice, description = product?.name, outletId, ...fields } = input;
  const goods = product !== null && isGoods(product);

  if (goods && !outletId) {
    throw fail(
      'STOCK_OUTLET_REQUIRED',
      `${product.name} is goods: pick the outlet it came from, whose stock it takes`,
    );
  }

  const line = { ...fields, stockOutletId: goods ? outletId : null };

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

/**
 * Posts one charge, on the split folio routed to take it when it is meant for a stay's main
 * folio; one with a source posts once, so posting it again returns the first.
 */
export const postCharge = async (
  tx: Tx,
  member: PluginMember,
  line: ChargeLine,
  route: ChargeRoute = 'extra',
) => {
  const { folioId, quantity, priceIn, ...charge } = line;
  const meant = await lockFolio(tx, folioId);
  const folio = await routed(tx, meant, route);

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

    if (posted && posted.folioId !== folio.id && posted.folioId !== meant.id) {
      throw fail('TAKEN', 'That source is already charged to another folio', { field: 'sourceId' });
    }

    if (posted) return posted;
  }

  const rules = await rulesFor(tx, await loadProperty(tx, folio.propertyId));

  const serviceDate = charge.serviceDate ?? rules.today;

  await assertDayOpen(tx, folio.propertyId, serviceDate);

  const place = charge.stockOutletId ? await stockPlace(tx, folio, charge.stockOutletId) : {};

  const [item] = await postItems(tx, member, folio, [
    { ...charge, ...place, ...priced(rules, quantity, priceIn(folio)), serviceDate },
  ]);

  const posted = found(item, 'charge');

  // Goods take their outlet's stock in core, even below 0: the guest had them already (the
  // minibar at check-out).
  if (posted.stockOutletId) await touchDoc(tx, chargeDoc(posted.id));

  await changed(tx, member, folio, folioReason('{{line}} added', { line: charge.description }));

  return posted;
};

/** The place in core a charge's goods leave: its outlet's, one of the folio's property. */
const stockPlace = async (tx: Tx, folio: FolioRow, outletId: string) => {
  const [outlet] = await tx
    .select({ id: outlets.id })
    .from(outlets)
    .where(and(eq(outlets.id, outletId), eq(outlets.propertyId, folio.propertyId)));

  const place = await placeAt(tx, found(outlet, 'outlet').id, { goods: true });

  return { stockBranchId: place.branchId, stockDepartmentId: place.departmentId };
};

const addCharge = callsCore(PERMISSIONS.folioCharge)
  .use(ofRecord('folio', 'folioId'))
  .route({
    summary:
      'Post a service or fee charge to an open folio, priced from a core product or a minor-unit price; goods name the outlet whose stock they leave (outletId)',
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

/**
 * An adjustment's line at the property's tax, as the charge it corrects was priced: one that
 * lowers the balance takes the tax off with it.
 */
export const adjustmentLine = (
  rules: Pick<Rules, 'taxPercent' | 'taxIncluded'>,
  input: Pick<AdjustInput, 'kind' | 'amount'>,
) => {
  const signed = adjustmentOf(input);
  const { taxAmount, amount } = priced(rules, 1, Math.abs(signed));

  return signed < 0
    ? { unitPrice: signed, taxAmount: -taxAmount, amount: -amount }
    : { unitPrice: signed, taxAmount, amount };
};

/** Posts an adjustment line; `approved` skips the approval limit, as approving one does. */
export const postAdjustment = async (
  tx: Tx,
  member: PluginMember,
  input: AdjustInput,
  approved = false,
) => {
  const folio = await lockFolio(tx, input.folioId);
  const rules = await rulesFor(tx, await loadProperty(tx, folio.propertyId));
  const line = adjustmentLine(rules, input);

  if (!approved && line.amount < 0) await takeOffWithinLimit(tx, folio, -line.amount);

  const [item] = await postItems(tx, member, folio, [
    { kind: input.kind, description: input.description, serviceDate: rules.today, ...line },
  ]);

  await changed(
    tx,
    member,
    folio,
    folioReason(`{{line}} (${input.kind})`, { line: input.description }),
  );
  await audit(tx, member, {
    folio,
    action: 'pms.folio.adjusted',
    changes: { kind: input.kind, description: input.description, amount: line.amount },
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

  if (!approved && item.amount > 0) await takeOffWithinLimit(tx, folio, item.amount);

  await assertDayOpen(tx, folio.propertyId, item.serviceDate);

  const [voided] = await voidItems(tx, member, { itemIds: [item.id], reason: input.reason });

  // Goods charged by mistake go back on their outlet's shelf.
  if (item.stockOutletId) await touchDoc(tx, chargeDoc(item.id));

  await changed(tx, member, folio, lineChanged(item, ' voided'));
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

export const chargeProcedures = { addCharge, adjust, voidItem };
