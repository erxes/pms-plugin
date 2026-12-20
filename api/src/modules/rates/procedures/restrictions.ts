import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, eq, gte, inArray, lte } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishChange, recordAudit } from '#/db/outbox.ts';
import { RESTRICTION_SCOPES, rateRestrictions } from '#/db/schema/rates.ts';
import { MAX_NIGHTS } from '#/lib/dates.ts';
import { fail, found } from '#/lib/errors.ts';
import { Day, Id, Weekdays } from '#/lib/validation.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { loadRoomType } from '#/modules/properties/procedures/roomTypes.ts';
import { loadRatePlan } from '#/modules/rates/services/quote.ts';
import { restrictionColumns } from '#/modules/rates/services/restrictions.ts';
import { reads, writes } from '#/orpc.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { removeNotesOf } from '#/modules/notes/services/notes.ts';
import { inOrder } from '#/lib/sequence.ts';
import { summary } from '#/manifest/summaries.ts';

const Restriction = createSelectSchema(rateRestrictions).omit({ orgId: true });

const Nights = z.int().min(1).max(MAX_NIGHTS);

const Fields = z.object({
  ratePlanId: Id.nullable().default(null),
  roomTypeId: Id.nullable().default(null),
  appliesTo: z.enum(RESTRICTION_SCOPES).default('everywhere'),
  dateFrom: Day,
  dateTo: Day,
  daysOfWeek: Weekdays.nullable().default(null),
  stopSell: z.boolean().default(false),
  closedToArrival: z.boolean().default(false),
  closedToDeparture: z.boolean().default(false),
  minStay: Nights.nullable().default(null),
  maxStay: Nights.nullable().default(null),
});

type Fields = z.infer<typeof Fields>;

const restricts = (fields: Fields) =>
  fields.stopSell ||
  fields.closedToArrival ||
  fields.closedToDeparture ||
  fields.minStay !== null ||
  fields.maxStay !== null;

const RESTRICTS = 'Set a stop sell, a closed arrival or departure, or a stay length';

const FIELDS =
  'YYYY-MM-DD dates inclusive, weekdays 0=Sun; no rate plan or room type means all of them; ' +
  '`everywhere` binds the desk, the website and channels, `channels` only OTAs';

const assertRestriction = async (tx: Tx, propertyId: string, fields: Fields) => {
  if (fields.dateTo < fields.dateFrom) {
    throw fail('ENDS_BEFORE_START', 'The restriction must end on or after the day it starts');
  }

  if (fields.minStay !== null && fields.maxStay !== null && fields.maxStay < fields.minStay) {
    throw fail('MIN_STAY_ABOVE_MAX', 'The shortest stay is longer than the longest');
  }

  if (fields.ratePlanId && (await loadRatePlan(tx, fields.ratePlanId)).propertyId !== propertyId) {
    throw fail('WRONG_PROPERTY', 'That rate plan is in another property', { field: 'ratePlanId' });
  }

  if (fields.roomTypeId && (await loadRoomType(tx, fields.roomTypeId)).propertyId !== propertyId) {
    throw fail('WRONG_PROPERTY', 'That room type is in another property', { field: 'roomTypeId' });
  }
};

const loadRestriction = async (tx: Tx, id: string) =>
  found(
    (
      await tx.select(restrictionColumns).from(rateRestrictions).where(eq(rateRestrictions.id, id))
    )[0],
    'restriction',
  );

const audit = async (
  tx: Tx,
  member: PluginMember,
  propertyId: string,
  changes: Record<string, unknown>,
) => {
  const property = await loadProperty(tx, propertyId);

  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: 'pms.restriction.changed',
    targetType: 'property',
    targetId: property.id,
    targetLabel: property.name,
    changes,
  });
  await publishChange(tx, member, {
    entityType: 'property',
    entityId: property.id,
    summary: summary('Restrictions of {{property}} were changed', { property: property.name }),
    changes,
  });
};

const list = reads(PERMISSIONS.view)
  .use(inProperty())
  .route({
    summary: 'Restrictions of a property that touch YYYY-MM-DD from..to (both inclusive), by start',
  })
  .input(z.object({ propertyId: Id, from: Day.optional(), to: Day.optional() }))
  .output(z.object({ items: z.array(Restriction) }))
  .handler(async ({ input, context: { tx } }) => ({
    items: await tx
      .select(restrictionColumns)
      .from(rateRestrictions)
      .where(
        and(
          eq(rateRestrictions.propertyId, input.propertyId),
          input.from ? gte(rateRestrictions.dateTo, input.from) : undefined,
          input.to ? lte(rateRestrictions.dateFrom, input.to) : undefined,
        ),
      )
      .orderBy(asc(rateRestrictions.dateFrom), asc(rateRestrictions.createdAt)),
  }));

const get = reads(PERMISSIONS.view)
  .use(ofRecord('restriction'))
  .route({ summary: 'A restriction by id' })
  .input(Within.extend({ id: Id }))
  .output(Restriction)
  .handler(({ input, context: { tx } }) => loadRestriction(tx, input.id));

const create = writes(PERMISSIONS.rateManage)
  .use(inProperty())
  .route({
    summary: `Close or limit rates on some nights: stop sell, closed to arrival or departure, shortest or longest stay; ${FIELDS}`,
  })
  .input(Fields.extend({ propertyId: Id }).refine(restricts, RESTRICTS))
  .output(Restriction)
  .handler(async ({ input, context: { tx, member } }) => {
    await loadProperty(tx, input.propertyId, 'share');
    await assertRestriction(tx, input.propertyId, input);

    const [saved] = await tx
      .insert(rateRestrictions)
      .values({ ...input, orgId: member.orgId, createdBy: member.userId })
      .returning(restrictionColumns);

    await audit(tx, member, input.propertyId, { added: input });

    return found(saved, 'restriction');
  });

const update = writes(PERMISSIONS.rateManage)
  .use(ofRecord('restriction'))
  .route({ summary: `Replace a restriction; ${FIELDS}` })
  .input(Fields.extend(Within.shape).extend({ id: Id }).refine(restricts, RESTRICTS))
  .output(Restriction)
  .handler(async ({ input: { id, propertyId: _property, ...fields }, context: { tx, member } }) => {
    const before = await loadRestriction(tx, id);

    await assertRestriction(tx, before.propertyId, fields);

    const [saved] = await tx
      .update(rateRestrictions)
      .set(fields)
      .where(eq(rateRestrictions.id, id))
      .returning(restrictionColumns);

    await audit(tx, member, before.propertyId, { before, after: fields });

    return found(saved, 'restriction');
  });

const remove = writes(PERMISSIONS.rateManage)
  .use(ofRecord('restriction'))
  .route({ summary: 'Delete a restriction, opening its nights again; irreversible' })
  .input(Within.extend({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const before = await loadRestriction(tx, input.id);

    await tx.delete(rateRestrictions).where(eq(rateRestrictions.id, before.id));
    await removeNotesOf(tx, 'rate_restriction', [before.id]);
    await audit(tx, member, before.propertyId, { removed: before });

    return { id: before.id };
  });

/** Deletes many of a property's restrictions at once; one it does not have is NOT_FOUND. */
const removeMany = writes(PERMISSIONS.rateManage)
  .use(inProperty())
  .route({
    summary: "Delete many of a property's restrictions at once, opening their nights again",
  })
  .input(z.object({ propertyId: Id, ids: z.array(Id).min(1).max(100) }))
  .output(z.object({ deleted: z.int() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const removed = await tx
      .delete(rateRestrictions)
      .where(
        and(
          inArray(rateRestrictions.id, input.ids),
          eq(rateRestrictions.propertyId, input.propertyId),
        ),
      )
      .returning();

    if (removed.length !== new Set(input.ids).size) found(undefined, 'restriction');

    await removeNotesOf(
      tx,
      'rate_restriction',
      removed.map((row) => row.id),
    );

    await inOrder(removed, (before) => audit(tx, member, before.propertyId, { removed: before }));

    return { deleted: removed.length };
  });

export const restrictionProcedures = { list, get, create, update, remove, removeMany };
