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
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import {
  changesSomething,
  Id,
  Money,
  NOTHING_TO_CHANGE,
  Text,
  TimeOfDay,
} from '#/lib/validation.ts';
import { DescribedTranslations } from '#/lib/translations.ts';
import { firstPageTotal, Page, pageOf, pageOutput } from '#/lib/pagination.ts';
import {
  markUsed,
  productForMenu,
  productPriceIn,
  updateProduct,
  withdrawProduct,
} from '#/modules/sync/core-products.ts';
import { isGoods, refreshMenus } from '#/modules/sync/copies.ts';
import { OfProduct, ProductDetails, productChanges } from '#/modules/sync/product-fields.ts';
import {
  DurationMinutes,
  loadService,
  Service,
  selectServices,
  WeeklyHours,
} from '../models/model.ts';
import { fail, found } from '#/lib/errors.ts';
import { servicePrices } from '../services/price.ts';
import { OrderFields } from '../services/place.ts';
import { checkKitchenOutlet } from '../services/kitchenOutlet.ts';

const onMenuAlready = (error: unknown): never => {
  if (uniqueViolation(error) === 'pms_services_org_property_product_key') {
    throw fail('TAKEN', 'This product is on the menu already', { field: 'productId' });
  }

  throw error;
};

const FILTER: FilterFields = {
  'subject.name': { expr: services.name, type: 'text' },
  'subject.description': { expr: services.description, type: 'text' },
  'subject.active': { expr: services.active, type: 'boolean' },
  'subject.price': { expr: inMajorUnits(services.price, properties.currency), type: 'number' },
};

const MenuFilter = Narrow.extend({ propertyId: Id, active: z.boolean().optional() });

const menu = (tx: Tx, input: z.infer<typeof MenuFilter>, userId: string, cursor?: string) =>
  selectServices(tx).where(
    and(
      eq(services.propertyId, input.propertyId),
      input.active === undefined ? undefined : eq(services.active, input.active),
      cursor
        ? sql`(${services.createdAt}, ${services.id}) < (select s.created_at, s.id from pms_services s where s.id = ${cursor})`
        : undefined,
      narrowed(input, { fields: FILTER, search: [services.name, services.description], userId }),
    ),
  );

const list = reads(PERMISSIONS.serviceView)
  .use(inProperty())
  .route({
    summary:
      'List all of a property’s menu services by name, prices in minor units; filter by active or search',
  })
  .input(MenuFilter)
  .output(z.array(Service))
  .handler(({ input, context: { tx, member } }) =>
    menu(tx, input, member.userId).orderBy(asc(services.name), asc(services.id)),
  );

const page = reads(PERMISSIONS.serviceView)
  .use(inProperty())
  .route({
    summary:
      'List a property’s menu services a page at a time, newest first; filter by active or search',
  })
  .input(MenuFilter.extend(Page.shape))
  .output(pageOutput(Service))
  .handler(async ({ input, context: { tx, member } }) => {
    const query = menu(tx, input, member.userId, input.cursor);
    const total = await firstPageTotal(tx, input.cursor, query);

    const rows = await query
      .orderBy(desc(services.createdAt), desc(services.id))
      .limit(input.limit + 1);

    return { ...pageOf(rows, input.limit), ...total };
  });

const get = reads(PERMISSIONS.serviceView)
  .use(ofRecord('service'))
  .route({ summary: 'Get one menu service by id' })
  .input(Within.extend({ id: Id }))
  .output(Service)
  .handler(({ input, context: { tx } }) => loadService(tx, input.id));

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
  kitchenOutletId: Id.nullable().optional(),
  productId: Id.optional(),
  price: Money.optional(),
  description: Text.default(''),
  translations: DescribedTranslations.default({}),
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
  const { currency } = await withOrg(orgId, async (tx) => {
    await checkKitchenOutlet(tx, input.propertyId, input.kitchenOutletId);

    return loadProperty(tx, input.propertyId);
  });

  return productForMenu(
    orgId,
    {
      ...ProductDetails.parse(input),
      productId: input.productId,
      name: input.name,
      price: input.price,
    },
    currency,
  );
};

const create = callsCore(PERMISSIONS.serviceManage)
  .use(inProperty())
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
      await checkKitchenOutlet(tx, property.id, input.kitchenOutletId);

      const [saved] = await tx
        .insert(services)
        .values({
          orgId: member.orgId,
          propertyId: property.id,
          kitchenOutletId: input.kitchenOutletId,
          productId: product.id,
          name: product.name,
          goods: isGoods(product),
          description: input.description,
          translations: input.translations,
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

const update = callsCore(PERMISSIONS.serviceManage)
  .use(ofRecord('service'))
  .route({
    summary:
      'Edit a menu service: price in minor units, HH:MM hours, active; name, code or images update the core product',
  })
  .input(
    OfProduct.extend({
      ...serviceHours,
      id: Id,
      kitchenOutletId: Id.nullable().optional(),
      price: Money.optional(),
      description: Text.optional(),
      translations: DescribedTranslations.optional(),
      active: z.boolean().optional(),
    })
      .extend(Within.shape)
      .refine(changesSomething('id', 'propertyId'), NOTHING_TO_CHANGE),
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
        kitchenOutletId,
        price,
        description,
        translations,
        active,
        propertyId: _property,
        ...ofProduct
      },
      context,
    }) => {
      const { orgId } = context.member;

      const before = await withOrg(orgId, async (tx) => {
        const service = await loadService(tx, id);
        await checkKitchenOutlet(tx, service.propertyId, kitchenOutletId);

        return service;
      });

      const changes = productChanges(before, ofProduct);
      const product = changes ? await updateProduct(orgId, before.productId, changes) : null;

      const fields = {
        price,
        description,
        translations,
        active,
        opensAt,
        closesAt,
        weeklyHours,
        durationMinutes,
        kitchenOutletId,
      };

      return withOrg(orgId, async (tx) => {
        await checkKitchenOutlet(tx, before.propertyId, kitchenOutletId);

        if (product) await refreshMenus(tx, product);

        if (Object.values(fields).some((value) => value !== undefined)) {
          await tx.update(services).set(fields).where(eq(services.id, id));
        }

        return loadService(tx, id);
      });
    },
  );

const quote = reads(PERMISSIONS.serviceView)
  .use(ofRecord('service'))
  .route({
    summary:
      'Quote a service at the requested quantity, in the property currency before additional tax',
  })
  .input(Within.extend({ id: Id, quantity: OrderFields.shape.quantity }))
  .output(z.object({ unitPrice: Money, currency: Service.shape.currency }))
  .handler(async ({ input, context: { tx } }) => {
    const service = await loadService(tx, input.id);
    const price = await servicePrices(tx, service.propertyId);

    return { unitPrice: price(service, input.quantity), currency: service.currency };
  });

export const serviceProcedures = { list, page, get, create, update, quote };
