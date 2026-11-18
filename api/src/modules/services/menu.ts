import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { uniqueViolation, withOrg } from '#/db/client.ts';
import { services } from '#/db/schema/services.ts';
import { callsCore, reads } from '#/orpc.ts';
import { type FilterFields, Narrow, narrowed } from '../listFilter.ts';
import { loadProperty } from '../properties/properties.ts';
import { changesSomething, Id, Money, NOTHING_TO_CHANGE, Short, Text } from '../shared.ts';
import {
  createServiceProduct,
  getProduct,
  markUsed,
  productPriceIn,
  updateProduct,
} from '../sync/core-products.ts';
import { refreshServices } from '../sync/copies.ts';
import { loadService, Service, selectServices } from './model.ts';
import { fail, found } from '#/errors.ts';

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
  'subject.price': { expr: services.price, type: 'number' },
};

const list = reads(PERMISSIONS.serviceView)
  .input(Narrow.extend({ propertyId: Id.optional(), active: z.boolean().optional() }).default({}))
  .output(z.array(Service))
  .handler(({ input, context: { tx, member } }) =>
    selectServices(tx)
      .where(
        and(
          input.propertyId ? eq(services.propertyId, input.propertyId) : undefined,
          input.active === undefined ? undefined : eq(services.active, input.active),
          narrowed(input, {
            fields: FILTER,
            search: [services.name, services.description],
            userId: member.userId,
          }),
        ),
      )
      .orderBy(asc(services.name), asc(services.id)),
  );

const get = reads(PERMISSIONS.serviceView)
  .input(z.object({ id: Id }))
  .output(Service)
  .handler(({ input, context: { tx } }) => loadService(tx, input.id));

/** A service is new (a name and a price: erxes gets its product) or sells a product erxes has. */
const Added = z
  .object({
    propertyId: Id,
    productId: Id.optional(),
    name: Short.min(1).optional(),
    price: Money.optional(),
    description: Text.default(''),
  })
  .refine((input) => input.productId !== undefined || input.name !== undefined, {
    path: ['name'],
    message: 'Name the service',
  })
  .refine((input) => input.productId !== undefined || input.price !== undefined, {
    path: ['price'],
    message: 'A new service needs a price',
  });

const productOf = async (orgId: string, input: z.infer<typeof Added>) => {
  if (input.productId) return getProduct(orgId, input.productId);

  const { currency } = await withOrg(orgId, (tx) => loadProperty(tx, input.propertyId));

  return createServiceProduct(orgId, {
    name: input.name ?? '',
    price: input.price ?? 0,
    currency,
  });
};

const create = callsCore(PERMISSIONS.serviceManage)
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
          price: input.price ?? productPriceIn(property.currency, product),
          syncedAt: new Date(product.updatedAt),
        })
        .returning({ id: services.id })
        .catch(onMenuAlready);

      return loadService(tx, found(saved, 'service').id);
    });

    await markUsed(member.orgId, product);

    return line;
  });

/** What erxes keeps of a service: a change to any of it goes to the product there first. */
const OfProduct = z.object({
  name: Short.min(1).optional(),
  code: z.string().trim().min(1).max(100).nullable().optional(),
  categoryId: Id.nullable().optional(),
  /** Core file ids; the first is the main image. */
  imageIds: z.array(Id).max(20).optional(),
});

const productChanges = (before: { name: string }, input: z.infer<typeof OfProduct>) => {
  const { name, ...rest } = OfProduct.parse(input);
  const changes = { ...rest, ...(name !== undefined && name !== before.name ? { name } : {}) };

  return Object.values(changes).some((value) => value !== undefined) ? changes : null;
};

const update = callsCore(PERMISSIONS.serviceManage)
  .input(
    OfProduct.extend({
      id: Id,
      price: Money.optional(),
      description: Text.optional(),
      active: z.boolean().optional(),
    }).refine(changesSomething('id'), NOTHING_TO_CHANGE),
  )
  .output(Service)
  .handler(async ({ input: { id, price, description, active, ...ofProduct }, context }) => {
    const { orgId } = context.member;
    const before = await withOrg(orgId, (tx) => loadService(tx, id));
    const changes = productChanges(before, ofProduct);
    const product = changes ? await updateProduct(orgId, before.productId, changes) : null;
    const fields = { price, description, active };

    return withOrg(orgId, async (tx) => {
      if (product) await refreshServices(tx, product);

      if (Object.values(fields).some((value) => value !== undefined)) {
        await tx.update(services).set(fields).where(eq(services.id, id));
      }

      return loadService(tx, id);
    });
  });

export const serviceProcedures = { list, get, create, update };
