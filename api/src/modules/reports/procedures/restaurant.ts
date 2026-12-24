import type { PluginMember } from '@erxes/plugin-sdk';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { fail } from '#/lib/errors.ts';
import { Day, Id } from '#/lib/validation.ts';
import { reads, readsCore } from '#/orpc.ts';
import { assertInOutlet, inProperty, outletsOf } from '#/modules/access/scope.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { loadOutlet } from '#/modules/restaurant/models/model.ts';
import { periodEnd } from '../queries/daily.ts';
import { categoriesOf } from '../queries/productCategories.ts';
import {
  byDayIn,
  byHourIn,
  byOutletIn,
  byStaffIn,
  paymentsIn,
  RestaurantReport,
  roomChargesIn,
  totalsIn,
  type Window,
} from '../queries/restaurant.ts';
import {
  Discount,
  discountsIn,
  Item,
  itemsIn,
  RemovedLine,
  removedLinesIn,
  TableRow,
  tablesIn,
  VoidedCheck,
  voidedChecksIn,
} from '../queries/restaurantDetail.ts';

const Period = z.object({
  propertyId: Id,
  from: Day,
  to: Day,
  /** One outlet's figures; every outlet the member works at when left out. */
  outletId: Id.optional(),
});

/**
 * The period as checks are counted, at the outlets the member works at, after the outlet asked
 * for is checked to be the property's and one of theirs.
 */
const windowOf = async (tx: Tx, member: PluginMember, input: z.infer<typeof Period>) => {
  const end = periodEnd(input.from, input.to);
  const property = await loadProperty(tx, input.propertyId);

  if (input.outletId && (await loadOutlet(tx, input.outletId)).propertyId !== property.id)
    throw fail('WRONG_PROPERTY', 'That outlet is in another property', { field: 'outletId' });

  if (input.outletId) await assertInOutlet(tx, member, input.outletId);

  const window: Window = {
    propertyId: property.id,
    from: input.from,
    end,
    timezone: property.timezone,
    outletIds: input.outletId ? [input.outletId] : await outletsOf(tx, member),
  };

  return { window, currency: property.currency };
};

const restaurant = reads(PERMISSIONS.reportView)
  .use(inProperty())
  .route({
    summary:
      "The restaurant's closed checks in the period: sales before tax, tax, discounts, guests, voids and room charges, by day, hour, outlet and the member who closed them, and how walk-in checks were paid. Days are the property's.",
  })
  .input(Period)
  .output(RestaurantReport)
  .handler(async ({ input, context: { tx, member } }) => {
    const { window, currency } = await windowOf(tx, member, input);

    return {
      currency,
      totals: await totalsIn(tx, window),
      byDay: await byDayIn(tx, window),
      byHour: await byHourIn(tx, window),
      byOutlet: await byOutletIn(tx, window),
      byStaff: await byStaffIn(tx, window),
      payments: await paymentsIn(tx, window),
      roomCharges: await roomChargesIn(tx, window),
    };
  });

const ItemWithCategory = Item.extend({ categoryName: z.string().nullable() });

const Category = z.object({
  /** Null for products with no category in core. */
  categoryName: z.string().nullable(),
  quantity: z.int(),
  amount: z.int(),
});

const restaurantItems = readsCore(PERMISSIONS.reportView)
  .use(inProperty())
  .route({
    summary:
      "What the restaurant's closed checks sold in the period by product, after each check's discount, and the same by the product's current category in core.",
  })
  .input(Period)
  .output(z.object({ items: z.array(ItemWithCategory), categories: z.array(Category) }))
  .handler(async ({ input, context: { member } }) => {
    const sold = await withOrg(member.orgId, async (tx) =>
      itemsIn(tx, (await windowOf(tx, member, input)).window),
    );

    const categoryOf = await categoriesOf(
      member.orgId,
      sold.map(({ productId }) => productId),
    );

    const items = sold.map((item) => ({
      ...item,
      categoryName: categoryOf.get(item.productId)?.name ?? null,
    }));

    const byCategory = new Map<string | null, z.infer<typeof Category>>();

    for (const item of items) {
      const category = byCategory.get(item.categoryName) ?? {
        categoryName: item.categoryName,
        quantity: 0,
        amount: 0,
      };

      category.quantity += item.quantity;
      category.amount += item.amount;
      byCategory.set(item.categoryName, category);
    }

    return {
      items,
      categories: Array.from(byCategory.values()).toSorted(
        (a, b) => b.amount - a.amount || (a.categoryName ?? '').localeCompare(b.categoryName ?? ''),
      ),
    };
  });

const restaurantVoids = reads(PERMISSIONS.reportView)
  .use(inProperty())
  .route({
    summary:
      'What was taken back at the restaurant in the period: voided checks, discounts given and lines removed from checks, each with who did it and why.',
  })
  .input(Period)
  .output(
    z.object({
      voidedChecks: z.array(VoidedCheck),
      discounts: z.array(Discount),
      removedLines: z.array(RemovedLine),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const { window } = await windowOf(tx, member, input);

    return {
      voidedChecks: await voidedChecksIn(tx, window),
      discounts: await discountsIn(tx, window),
      removedLines: await removedLinesIn(tx, window),
    };
  });

const restaurantTables = reads(PERMISSIONS.reportView)
  .use(inProperty())
  .route({
    summary:
      "Each table's closed checks in the period: how many, guests, minutes a check stayed open on average and sales before tax.",
  })
  .input(Period)
  .output(z.object({ tables: z.array(TableRow) }))
  .handler(async ({ input, context: { tx, member } }) => {
    const { window } = await windowOf(tx, member, input);

    return { tables: await tablesIn(tx, window) };
  });

export const restaurantReports = {
  restaurant,
  restaurantItems,
  restaurantVoids,
  restaurantTables,
};
