import { POS_READS } from '#/modules/restaurant/rules/access.ts';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { outlets } from '#/db/schema/restaurant.ts';
import { reads, writes } from '#/orpc.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { type FilterFields, Narrow, narrowed } from '#/modules/listFilter.ts';
import { NamedTranslations } from '#/lib/translations.ts';
import { changesSomething, Id, Name, NOTHING_TO_CHANGE } from '#/lib/validation.ts';
import { found } from '#/lib/errors.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { loadOutlet, Outlet, selectOutlets } from '../models/model.ts';
import { refuseOutletBusy } from '../services/hallTables.ts';
import { refuseKitchenInUse } from '#/modules/services/services/kitchenOutlet.ts';
import { hallProcedures } from './halls.ts';
import { menuProcedures } from './menu.ts';
import { tableProcedures } from './tables.ts';

/** The notes a waiter adds to a line with a tap, in order, each once. */
const QuickNotes = z
  .array(z.string().trim().min(1).max(60))
  .max(30)
  .transform((notes) => [...new Set(notes)]);

/** A local time of day, 00:00 to 23:59. */
const Time = z.string().regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/u, 'Enter a time such as 09:30');

const Hours = {
  opensAt: Time.optional(),
  closesAt: Time.optional(),
  bookingMinutes: z.int().min(15).max(720).optional(),
};

/**
 * Core's branch and department, one place, whose stock the outlet sells goods from. Neither is
 * the organisation's only place, until another outlet names one. A field left out stays.
 */
const StockPlace = {
  branchId: Id.nullable().optional(),
  departmentId: Id.nullable().optional(),
};

const FILTER: FilterFields = {
  'subject.name': { expr: outlets.name, type: 'text' },
  'subject.active': { expr: outlets.active, type: 'boolean' },
};

const list = reads(POS_READS)
  .use(inProperty())
  .route({ summary: "List a property's restaurants and bars, active or all" })
  .input(Narrow.extend({ propertyId: Id, active: z.boolean().optional() }))
  .output(z.array(Outlet))
  .handler(({ input, context: { tx, member } }) =>
    selectOutlets(tx)
      .where(
        and(
          eq(outlets.propertyId, input.propertyId),
          input.active === undefined ? undefined : eq(outlets.active, input.active),
          narrowed(input, { fields: FILTER, search: [outlets.name], userId: member.userId }),
        ),
      )
      .orderBy(asc(outlets.name), asc(outlets.id)),
  );

const get = reads(POS_READS)
  .use(ofRecord('outlet'))
  .route({ summary: 'Get one restaurant or bar by id' })
  .input(Within.extend({ id: Id }))
  .output(Outlet)
  .handler(({ input, context: { tx } }) => loadOutlet(tx, input.id));

const create = writes(PERMISSIONS.outletManage)
  .use(inProperty())
  .route({
    summary:
      'Add a restaurant or bar to a property; branchId and departmentId are the core org units whose stock it sells goods from',
  })
  .input(
    z.object({
      propertyId: Id,
      name: Name,
      translations: NamedTranslations.default({}),
      quickNotes: QuickNotes.default([]),
      ...Hours,
      ...StockPlace,
    }),
  )
  .output(Outlet)
  .handler(async ({ input, context: { tx, member } }) => {
    const property = await loadProperty(tx, input.propertyId);

    const [saved] = await tx
      .insert(outlets)
      .values({
        orgId: member.orgId,
        propertyId: property.id,
        name: input.name,
        translations: input.translations,
        quickNotes: input.quickNotes,
        opensAt: input.opensAt,
        closesAt: input.closesAt,
        bookingMinutes: input.bookingMinutes,
        branchId: input.branchId,
        departmentId: input.departmentId,
      })
      .returning({ id: outlets.id });

    return loadOutlet(tx, found(saved, 'outlet').id);
  });

/** An outlet is turned off, never deleted: its checks are the hotel's records. */
const update = writes(PERMISSIONS.outletManage)
  .use(ofRecord('outlet'))
  .route({
    summary:
      "Change a restaurant or bar's name, hours, quick notes or stock branch and department, or turn it off",
  })
  .input(
    z
      .object({
        id: Id,
        propertyId: Within.shape.propertyId,
        name: Name.optional(),
        translations: NamedTranslations.optional(),
        active: z.boolean().optional(),
        quickNotes: QuickNotes.optional(),
        ...Hours,
        ...StockPlace,
      })
      .refine(changesSomething('id', 'propertyId'), NOTHING_TO_CHANGE),
  )
  .output(Outlet)
  .handler(async ({ input: { id, propertyId: _property, ...fields }, context: { tx } }) => {
    await loadOutlet(tx, id);

    if (fields.active === false) {
      await refuseKitchenInUse(tx, id);
      await refuseOutletBusy(tx, id);
    }

    await tx.update(outlets).set(fields).where(eq(outlets.id, id));

    return loadOutlet(tx, id);
  });

export const outletProcedures = {
  list,
  get,
  create,
  update,
  ...tableProcedures,
  ...hallProcedures,
  ...menuProcedures,
};
