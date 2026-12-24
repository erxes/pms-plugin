import { POS_READS } from '#/modules/restaurant/rules/access.ts';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, uniqueViolation, withOrg } from '#/db/client.ts';
import { properties } from '#/db/schema/property.ts';
import { DIETARY_TAGS, outletItems, outlets } from '#/db/schema/restaurant.ts';
import { callsCore, reads, readsCore } from '#/orpc.ts';
import { leftAt } from '#/modules/stock/left.ts';
import { waitsForPlace } from '#/modules/stock/places.ts';
import {
  markUsed,
  productForMenu,
  productPriceIn,
  updateProduct,
  withdrawProduct,
} from '#/modules/sync/core-products.ts';
import { outletItemCopy, refreshMenus } from '#/modules/sync/copies.ts';
import { OfProduct, ProductDetails, productChanges } from '#/modules/sync/product-fields.ts';
import { type FilterFields, Narrow, narrowed } from '#/modules/listFilter.ts';
import { inMajorUnits } from '#/lib/money.ts';
import { firstPageTotal, Page, pageOf, pageOutput } from '#/lib/pagination.ts';
import { DescribedTranslations } from '#/lib/translations.ts';
import { changesSomething, Id, Money, NOTHING_TO_CHANGE, Text } from '#/lib/validation.ts';
import { fail, found } from '#/lib/errors.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { priceMenu } from '../services/menuPrices.ts';
import { inPropertyOf, loadItem, loadOutlet, OutletItem, selectItems } from '../models/model.ts';
import { menuSaleProcedures } from './menuSale.ts';

/** What the dish is, the same on each line of its product at the property's outlets. */
const Dish = z.object({
  description: Text.max(1000).optional(),
  translations: DescribedTranslations.optional(),
  prepMinutes: z.int().min(1).max(600).nullable().optional(),
  dietary: z
    .array(z.enum(DIETARY_TAGS))
    .max(DIETARY_TAGS.length)
    .transform((tags) => [...new Set(tags)])
    .optional(),
});

type Dish = z.infer<typeof Dish>;

const dishOf = ({ description, translations, prepMinutes, dietary }: Dish) =>
  Object.fromEntries(
    Object.entries({ description, translations, prepMinutes, dietary }).filter(
      ([, value]) => value !== undefined,
    ),
  );

/**
 * Gives each of the property's lines of the product the dish's new description, texts, time and
 * tags; another property describes its own.
 */
const setDish = async (tx: Tx, propertyId: string, productId: string, dish: Dish) => {
  const fields = dishOf(dish);

  if (Object.keys(fields).length) {
    await tx
      .update(outletItems)
      .set(fields)
      .where(and(eq(outletItems.productId, productId), inPropertyOf(tx, propertyId)));
  }
};

const items = reads(POS_READS)
  .use(ofRecord('outlet', 'outletId'))
  .route({ summary: "List an outlet's menu lines with their product's price and category" })
  .input(
    Within.extend({
      outletId: Id,
      active: z.boolean().optional(),
      selling: z.boolean().default(false),
    }),
  )
  .output(z.array(OutletItem))
  .handler(async ({ input, context: { tx } }) => {
    const rows = await selectItems(tx)
      .where(
        and(
          eq(outletItems.outletId, input.outletId),
          input.active === undefined ? undefined : eq(outletItems.active, input.active),
        ),
      )
      .orderBy(asc(outletItems.name), asc(outletItems.id));

    const propertyId = rows[0]?.propertyId;

    return input.selling && propertyId ? priceMenu(tx, propertyId, rows) : rows;
  });

/**
 * Dishes and services have no stock, so they are left out, as are the goods of an outlet waiting
 * for its place: nothing says which stock is theirs, and a sale is refused with the reason.
 */
const stock = readsCore(POS_READS)
  .use(ofRecord('outlet', 'outletId'))
  .route({ summary: 'List what an outlet can still sell of each goods line on its menu' })
  .input(Within.extend({ outletId: Id }))
  .output(z.array(z.object({ itemId: Id, left: z.number() })))
  .handler(async ({ input, context: { member } }) => {
    const { place, goods } = await withOrg(member.orgId, async (tx) => {
      const [outlet] = await tx
        .select({
          branchId: outlets.branchId,
          departmentId: outlets.departmentId,
          waits: waitsForPlace,
        })
        .from(outlets)
        .where(eq(outlets.id, input.outletId));

      const { waits, ...at } = found(outlet, 'outlet');

      if (waits) return { place: at, goods: [] };

      const rows = await tx
        .select({ itemId: outletItems.id, productId: outletItems.productId })
        .from(outletItems)
        .where(
          and(
            eq(outletItems.outletId, input.outletId),
            eq(outletItems.goods, true),
            eq(outletItems.active, true),
          ),
        );

      return { place: at, goods: rows };
    });

    const left = await leftAt(
      member.orgId,
      place,
      goods.map(({ productId }) => productId),
    );

    return goods.map(({ itemId, productId }) => ({ itemId, left: left.get(productId) ?? 0 }));
  });

const FILTER: FilterFields = {
  'subject.name': { expr: outletItems.name, type: 'text' },
  'subject.outletId': { expr: outletItems.outletId, type: 'select' },
  'subject.categoryId': { expr: outletItems.categoryId, type: 'select' },
  'subject.active': { expr: outletItems.active, type: 'boolean' },
  'subject.price': { expr: inMajorUnits(outletItems.price, properties.currency), type: 'number' },
};

const MenuFilter = Narrow.extend({
  propertyId: Id,
  outletId: Id.optional(),
  productId: Id.optional(),
  active: z.boolean().optional(),
});

const menuOf = (tx: Tx, input: z.infer<typeof MenuFilter>, userId: string, cursor?: string) =>
  selectItems(tx).where(
    and(
      eq(outlets.propertyId, input.propertyId),
      input.outletId ? eq(outletItems.outletId, input.outletId) : undefined,
      input.productId ? eq(outletItems.productId, input.productId) : undefined,
      input.active === undefined ? undefined : eq(outletItems.active, input.active),
      cursor
        ? sql`(${outletItems.createdAt}, ${outletItems.id}) < (select i.created_at, i.id from pms_outlet_items i where i.id = ${cursor})`
        : undefined,
      narrowed(input, { fields: FILTER, search: [outletItems.name], userId }),
    ),
  );

/** A property's menu lines, newest first, a page at a time. */
const menu = reads(POS_READS)
  .use(inProperty())
  .route({ summary: 'List menu lines a page at a time, filtered by outlet, name or category' })
  .input(MenuFilter.extend(Page.shape))
  .output(pageOutput(OutletItem))
  .handler(async ({ input, context: { tx, member } }) => {
    const query = menuOf(tx, input, member.userId, input.cursor);
    const total = await firstPageTotal(tx, input.cursor, query);

    const rows = await query
      .orderBy(desc(outletItems.createdAt), desc(outletItems.id))
      .limit(input.limit + 1);

    return { ...pageOf(rows, input.limit), ...total };
  });

const getItem = reads(POS_READS)
  .use(ofRecord('item'))
  .route({ summary: 'Get one menu line by id' })
  .input(Within.extend({ id: Id }))
  .output(OutletItem)
  .handler(({ input, context: { tx } }) => loadItem(tx, input.id));

const onMenuAlready = (error: unknown): never => {
  if (uniqueViolation(error) === 'pms_outlet_items_org_outlet_product_key') {
    throw fail('TAKEN', 'This product is on the menu already', { field: 'productId' });
  }

  throw error;
};

/** A menu line is new (a name and a price: erxes gets its product) or sells a product erxes has. */
const Added = OfProduct.extend(Dish.shape)
  .extend(Within.shape)
  .extend({
    outletId: Id,
    productId: Id.optional(),
    price: Money.optional(),
  })
  .refine((input) => input.productId !== undefined || input.name !== undefined, {
    path: ['name'],
    message: 'Name the dish or drink',
  })
  .refine((input) => input.productId === undefined || input.name === undefined, {
    path: ['name'],
    message: 'A product erxes has keeps its own name',
  })
  .refine((input) => input.productId !== undefined || input.price !== undefined, {
    path: ['price'],
    message: 'A new dish or drink needs a price',
  });

const addItem = callsCore(PERMISSIONS.outletManage)
  .use(ofRecord('outlet', 'outletId'))
  .route({ summary: "Sell an erxes product, or a new one, on an outlet's menu at its price" })
  .input(Added)
  .output(OutletItem)
  .handler(async ({ input, context: { member } }) => {
    const outlet = await withOrg(member.orgId, (tx) => loadOutlet(tx, input.outletId));
    const { currency } = outlet;

    const product = await productForMenu(
      member.orgId,
      {
        ...ProductDetails.parse(input),
        productId: input.productId,
        name: input.name,
        price: input.price,
      },
      currency,
    );

    const item = await withOrg(member.orgId, async (tx) => {
      // A product another of the property's outlets sells already is the same dish here.
      const [sibling] = await tx
        .select({
          description: outletItems.description,
          translations: outletItems.translations,
          prepMinutes: outletItems.prepMinutes,
          dietary: outletItems.dietary,
        })
        .from(outletItems)
        .where(and(eq(outletItems.productId, product.id), inPropertyOf(tx, outlet.propertyId)))
        .limit(1);

      const [saved] = await tx
        .insert(outletItems)
        .values({
          ...sibling,
          ...dishOf(input),
          ...outletItemCopy(product),
          orgId: member.orgId,
          outletId: input.outletId,
          productId: product.id,
          price: input.price ?? productPriceIn(currency, product),
        })
        .returning({ id: outletItems.id })
        .catch(onMenuAlready);

      await setDish(tx, outlet.propertyId, product.id, input);

      return loadItem(tx, found(saved, 'outlet_item').id);
    }).catch(async (error: unknown) => {
      // A product made for this line and not put on the menu is taken back.
      if (!input.productId) await withdrawProduct(member.orgId, product.id);

      throw error;
    });

    await markUsed(member.orgId, product);

    return item;
  });

/**
 * The name, code, category and pictures are the product's in erxes, so changing them changes it;
 * the price and whether it sells are the outlet's.
 */
const updateItem = callsCore(PERMISSIONS.outletManage)
  .use(ofRecord('item'))
  .route({ summary: "Change a menu line's price, description, minutes or dietary tags" })
  .input(
    OfProduct.extend(Dish.shape)
      .extend(Within.shape)
      .extend({
        id: Id,
        price: Money.optional(),
        active: z.boolean().optional(),
      })
      .refine(changesSomething('id', 'propertyId'), NOTHING_TO_CHANGE),
  )
  .output(OutletItem)
  .handler(async ({ input, context: { member } }) => {
    const {
      id,
      propertyId: _property,
      price,
      active,
      description,
      translations,
      prepMinutes,
      dietary,
      ...ofProduct
    } = input;

    const before = await withOrg(member.orgId, (tx) => loadItem(tx, id));
    const changes = productChanges(before, ofProduct);
    const product = changes ? await updateProduct(member.orgId, before.productId, changes) : null;

    return withOrg(member.orgId, async (tx) => {
      if (product) await refreshMenus(tx, product);

      await setDish(tx, before.propertyId, before.productId, {
        description,
        translations,
        prepMinutes,
        dietary,
      });

      if (price !== undefined || active !== undefined) {
        await tx.update(outletItems).set({ price, active }).where(eq(outletItems.id, id));
      }

      return loadItem(tx, id);
    });
  });

export const menuProcedures = {
  items,
  stock,
  menu,
  getItem,
  addItem,
  updateItem,
  ...menuSaleProcedures,
};
