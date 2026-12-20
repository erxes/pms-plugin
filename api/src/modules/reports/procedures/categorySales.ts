import { and, eq, gte, isNull, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { folioItems, folios, ITEM_KINDS } from '#/db/schema/folios.ts';
import { passCoreError } from '@erxes/plugin-sdk';
import { Day, Id } from '#/lib/validation.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { productsOf } from '#/modules/sync/core-products.ts';
import { readsCore } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { periodEnd } from '../queries/daily.ts';

const Category = z.object({
  categoryId: Id.nullable(),
  /**
   * What the charges are when they have no product category: room nights, fees, discounts,
   * adjustments or services. Null on a category's row.
   */
  kind: z.enum(ITEM_KINDS).nullable(),
  name: z.string().nullable(),
  amount: z.int(),
  tax: z.int(),
});

export const categorySales = readsCore(PERMISSIONS.reportView)
  .use(inProperty())
  .route({
    summary:
      'Posted folio sales by current product category and service date, including restaurant and service orders. Charges with no product category are grouped by kind (room nights, fees, discounts, adjustments, services), so the total keeps them.',
  })
  .input(z.object({ propertyId: Id, from: Day, to: Day }))
  .output(z.object({ currency: z.string(), categories: z.array(Category) }))
  .handler(async ({ input, context: { member } }) => {
    const end = periodEnd(input.from, input.to);

    const { currency, rows } = await withOrg(member.orgId, async (tx) => {
      const property = await loadProperty(tx, input.propertyId);

      const byProduct = await tx
        .select({
          productId: folioItems.productId,
          kind: folioItems.kind,
          amount: sql<number>`sum(${folioItems.amount})`.mapWith(Number),
          tax: sql<number>`sum(${folioItems.taxAmount})`.mapWith(Number),
        })
        .from(folioItems)
        .innerJoin(folios, eq(folios.id, folioItems.folioId))
        .where(
          and(
            eq(folios.propertyId, property.id),
            isNull(folioItems.voidedAt),
            gte(folioItems.serviceDate, input.from),
            lt(folioItems.serviceDate, end),
          ),
        )
        .groupBy(folioItems.productId, folioItems.kind);

      return { currency: property.currency, rows: byProduct };
    });

    const ids = rows.flatMap(({ productId }) => (productId ? [productId] : []));
    const products = await productsOf(member.orgId, ids).catch(passCoreError('products'));

    const names = products.some((product) => product.categoryId !== null)
      ? (
          await core
            .forOrg(member.orgId)
            .productCategories.list()
            .catch(passCoreError('product categories'))
        ).data
      : [];

    const categoriesById = new Map(names.map((category) => [category.id, category]));

    const categoryOf = new Map(
      products.map(({ id, categoryId }) => [
        id,
        categoryId ? categoriesById.get(categoryId) : null,
      ]),
    );

    const totals = new Map<string | null, z.infer<typeof Category>>();

    for (const row of rows) {
      const current = row.productId ? categoryOf.get(row.productId) : null;
      const categoryId = current?.id ?? null;
      const kind = current ? null : row.kind;
      const key = categoryId ?? `kind:${row.kind}`;

      const category = totals.get(key) ?? {
        categoryId,
        kind,
        name: current?.name ?? null,
        amount: 0,
        tax: 0,
      };

      category.amount += row.amount;
      category.tax += row.tax;
      totals.set(key, category);
    }

    return {
      currency,
      categories: Array.from(totals.values()).toSorted(
        (a, b) =>
          b.amount - a.amount ||
          (a.categoryId ?? a.kind ?? '').localeCompare(b.categoryId ?? b.kind ?? ''),
      ),
    };
  });
