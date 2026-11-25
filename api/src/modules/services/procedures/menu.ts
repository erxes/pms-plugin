import { inMajorUnits } from '#/lib/money.ts';
import { and, asc, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, uniqueViolation, withOrg } from '#/db/client.ts';
import { properties } from '#/db/schema/property.ts';
import { services } from '#/db/schema/services.ts';
import { callsCore, reads } from '#/orpc.ts';
import { type FilterFields, Narrow, narrowed } from '#/modules/listFilter.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import {
  changesSomething,
  Id,
  Money,
  NOTHING_TO_CHANGE,
  Short,
  Text,
  TimeOfDay,
} from '#/lib/validation.ts';
import { Page, pageOf } from '#/lib/pagination.ts';
import {
  createProduct,
  getProduct,
  markUsed,
  productPriceIn,
  updateProduct,
  withdrawProduct,
} from '#/modules/sync/core-products.ts';
import { refreshServices } from '#/modules/sync/copies.ts';
import {
  DurationMinutes,
  loadService,
  Service,
  selectServices,
  WeeklyHours,
} from '../models/model.ts';
import { fail, found } from '#/lib/errors.ts';

const onMenuAlready = (error: unknown): never => {
  if (uniqueViolation(error) === 'pms_services_org_property_product_key') {
    throw fail('TAKEN', 'This product is on the menu already', { field: 'productId' });
  }

  throw error;
};

const FILTER: FilterFields = {
  'subject.name': { expr: services.name, type: 'text' },
  'subject.description': { expr: services.description, type: 'text' },
  'subject.propertyId': { expr: services.propertyId, type: 'select' },
  'subject.active': { expr: services.active, type: 'boolean' },
  'subject.price': { expr: inMajorUnits(services.price, properties.currency), type: 'number' },
};

const MenuFilter = Narrow.extend({ propertyId: Id.optional(), active: z.boolean().optional() });

const menu = (tx: Tx, input: z.infer<typeof MenuFilter>, userId: string, cursor?: string) =>
  selectServices(tx).where(
    and(
      input.propertyId ? eq(services.propertyId, input.propertyId) : undefined,
      input.active === undefined ? undefined : eq(services.active, input.active),
      cursor
        ? sql`(${services.createdAt}, ${services.id}) < (select s.created_at, s.id from pms_services s where s.id = ${cursor})`
        : undefined,
      narrowed(input, { fields: FILTER, search: [services.name, services.description], userId }),
    ),
  );

const list = reads(PERMISSIONS.serviceView)
  .route({
    summary:
      'List all menu services by name, prices in minor units; filter by property, active or search',
  })
  .input(MenuFilter.default({}))
  .output(z.array(Service))
  .handler(({ input, context: { tx, member } }) =>
    menu(tx, input, member.userId).orderBy(asc(services.name), asc(services.id)),
  );

const page = reads(PERMISSIONS.serviceView)
  .route({
    summary:
      'List menu services a page at a time, newest first; filter by property, active or search',
  })
  .input(MenuFilter.extend(Page.shape))
  .output(z.object({ items: z.array(Service), nextCursor: z.string().nullable() }))
  .handler(async ({ input, context: { tx, member } }) =>
    pageOf(
      await menu(tx, input, member.userId, input.cursor)
        .orderBy(desc(services.createdAt), desc(services.id))
        .limit(input.limit + 1),
      input.limit,
    ),
  );

const get = reads(PERMISSIONS.serviceView)
  .route({ summary: 'Get one menu service by id' })
  .input(z.object({ id: Id }))
  .output(Service)
  .handler(({ input, context: { tx } }) => loadService(tx, input.id));

const ProductDetails = z.object({
  code: z.string().trim().min(1).max(100).nullable().optional(),
  categoryId: Id.nullable().optional(),
  /** Core file ids; the first is the main image. */
  imageIds: z.array(Id).max(20).optional(),
});

const OfProduct = ProductDetails.extend({ name: Short.min(1).optional() });

const serviceHours = {
  opensAt: TimeOfDay.nullable().optional(),
  closesAt: TimeOfDay.nullable().optional(),
  durationMinutes: DurationMinutes,
  weeklyHours: WeeklyHours.nullable().optional(),
};

/** A service is new (a name and a price: erxes gets its product) or sells a product erxes has. */
const Added = OfProduct.extend({
  ...serviceHours,
  propertyId: Id,
  productId: Id.optional(),
  price: Money.optional(),
  description: Text.default(''),
})
  .refine((input) => input.productId !== undefined || input.name !== undefined, {
    path: ['name'],
    message: 'Name the service',
  })
  .refine((input) => input.productId === undefined || input.name === undefined, {
    path: ['name'],
    message: 'A product erxes has keeps its own name',
  })
  .refine((input) => input.productId !== undefined || input.price !== undefined, {
    path: ['price'],
    message: 'A new service needs a price',
  });

const productOf = async (orgId: string, input: z.infer<typeof Added>) => {
  if (input.productId) return getProduct(orgId, input.productId);

  const { currency } = await withOrg(orgId, (tx) => loadProperty(tx, input.propertyId));

  return createProduct(orgId, {
    ...ProductDetails.parse(input),
    name: input.name ?? '',
    price: input.price ?? 0,
    currency,
  });
};

const create = callsCore(PERMISSIONS.serviceManage)
  .route({
    summary:
      'Add a service to a property menu from a core product, or a new one created in core; price in minor units',
  })
  .input(Added)
  .output(Service)
  .handler(async ({ input, context: { member } }) => {
    const product = await productOf(member.orgId, input);

    const line = await withOrg(member.orgId, async (tx) => {
      const property = await loadProperty(tx, input.propertyId);

      const [saved] = await tx
        .insert(services)
        .values({
          orgId: member.orgId,
          propertyId: property.id,
          productId: product.id,
          name: product.name,
          description: input.description,
          opensAt: input.opensAt,
          closesAt: input.closesAt,
          weeklyHours: input.weeklyHours,
          durationMinutes: input.durationMinutes,
          price: input.price ?? productPriceIn(property.currency, product),
          syncedAt: new Date(product.updatedAt),
        })
        .returning({ id: services.id })
        .catch(onMenuAlready);

      return loadService(tx, found(saved, 'service').id);
    }).catch(async (error: unknown) => {
      // A product made for this line and not put on the menu is taken back.
      if (!input.productId) await withdrawProduct(member.orgId, product.id);

      throw error;
    });

    await markUsed(member.orgId, product);

    return line;
  });

const productChanges = (before: { name: string }, input: z.infer<typeof OfProduct>) => {
  const { name, ...rest } = OfProduct.parse(input);
  const changes = { ...rest, ...(name !== undefined && name !== before.name ? { name } : {}) };

  return Object.values(changes).some((value) => value !== undefined) ? changes : null;
};

const update = callsCore(PERMISSIONS.serviceManage)
  .route({
    summary:
      'Edit a menu service: price in minor units, HH:MM hours, active; name, code or images update the core product',
  })
  .input(
    OfProduct.extend({
      ...serviceHours,
      id: Id,
      price: Money.optional(),
      description: Text.optional(),
      active: z.boolean().optional(),
    }).refine(changesSomething('id'), NOTHING_TO_CHANGE),
  )
  .output(Service)
  .handler(
    async ({
      input: {
        id,
        opensAt,
        closesAt,
        weeklyHours,
        durationMinutes,
        price,
        description,
        active,
        ...ofProduct
      },
      context,
    }) => {
      const { orgId } = context.member;
      const before = await withOrg(orgId, (tx) => loadService(tx, id));
      const changes = productChanges(before, ofProduct);
      const product = changes ? await updateProduct(orgId, before.productId, changes) : null;

      const fields = {
        price,
        description,
        active,
        opensAt,
        closesAt,
        weeklyHours,
        durationMinutes,
      };

      return withOrg(orgId, async (tx) => {
        if (product) await refreshServices(tx, product);

        if (Object.values(fields).some((value) => value !== undefined)) {
          await tx.update(services).set(fields).where(eq(services.id, id));
        }

        return loadService(tx, id);
      });
    },
  );

export const serviceProcedures = { list, page, get, create, update };
