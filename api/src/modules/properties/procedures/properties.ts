import { POS_READS } from '#/modules/restaurant/rules/access.ts';
import { and, asc, desc, eq, getTableColumns, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, uniqueViolation, withOrg } from '#/db/client.ts';
import { publishChange, recordAudit } from '#/db/outbox.ts';
import { properties, propertySettings, PROPERTY_TYPES, rooms } from '#/db/schema/property.ts';
import { isTimezone, todayIn } from '#/lib/dates.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
import { acrossProperties, inProperty } from '#/modules/access/scope.ts';
import { accessibleProperties, accessOf } from '#/modules/access/services/access.ts';
import { logger } from '#/runtime/logger.ts';
import { type FilterFields, Narrow, narrowed } from '#/modules/listFilter.ts';
import { settingsFor } from '#/modules/settings/services/settings.ts';
import {
  changesSomething,
  Code,
  Currency,
  Email,
  Id,
  Labels,
  Name,
  NOTHING_TO_CHANGE,
  Short,
  Text,
} from '#/lib/validation.ts';
import { PropertyTranslations } from '#/lib/translations.ts';
import { firstPageTotal, OptionalPage, pageOf, pageOutput } from '#/lib/pagination.ts';
import { fail, found } from '#/lib/errors.ts';
import {
  freePortal,
  joinPortal,
  keepPortal,
  PortalChoice,
  websiteRow,
} from '#/modules/website/services/corePortal.ts';
import { assertCurrencyFree, assertNothingAhead } from '../rules/guards.ts';
import { assertPlanRoom } from '#/modules/access/services/limits.ts';
import { countsOf, roomCountsBy } from '#/modules/properties/queries/roomCounts.ts';
import { summary } from '#/manifest/summaries.ts';

const { orgId, ...columns } = getTableColumns(properties);

export type PropertyRow = Omit<typeof properties.$inferSelect, 'orgId'>;

/** The columns a property once overrode the workspace settings with; its settings row holds them now. */
const RETIRED = {
  holdMinutes: true,
  checkInTime: true,
  checkOutTime: true,
  taxPercent: true,
  taxIncluded: true,
  requireInspection: true,
  dayClosesAt: true,
  autoNoShow: true,
  requiredGuestDetails: true,
  reservationPrefix: true,
  folioPrefix: true,
  maintenancePrefix: true,
  checkPrefix: true,
} as const;

export const Property = createSelectSchema(properties, { translations: PropertyTranslations }).omit(
  { orgId: true, ...RETIRED },
);

const Timezone = z
  .string()
  .trim()
  .max(60)
  .refine(isTimezone, 'an IANA zone such as Asia/Ulaanbaatar');

// Strict, so a script still sending a setting moved to settings.update is told, not ignored.
const Fields = z.strictObject({
  code: Code,
  name: Name,
  type: z.enum(PROPERTY_TYPES).optional(),
  description: Text.optional(),
  address: Short.optional(),
  city: Short.optional(),
  country: Short.optional(),
  region: Short.optional(),
  postalCode: Short.optional(),
  latitude: z.number().min(-90).max(90).nullable().optional(),
  longitude: z.number().min(-180).max(180).nullable().optional(),
  starRating: z.int().min(1).max(5).nullable().optional(),
  phone: Short.optional(),
  email: Email.optional(),
  timezone: Timezone,
  currency: Currency,
  amenities: Labels.optional(),
  policies: Text.optional(),
  translations: PropertyTranslations.optional(),
});

export const loadProperty = async (tx: Tx, id: string, lock?: 'share' | 'update') => {
  const query = tx.select(columns).from(properties).where(eq(properties.id, id));

  return found((await (lock ? query.for(lock) : query))[0], 'property');
};

export const openProperty = async (tx: Tx, id: string, lock?: 'share' | 'update') => {
  const property = await loadProperty(tx, id, lock);

  if (property.status === 'archived') {
    throw fail('WRONG_STATUS', `${property.name} is archived: it takes no new reservations`, {
      status: property.status,
    });
  }

  return property;
};

/** The settings a property works by, and its today in its own time zone. */
export const rulesFor = async (tx: Tx, property: PropertyRow) => ({
  ...(await settingsFor(tx, property.id)),
  today: todayIn(property.timezone),
});

export type Rules = Awaited<ReturnType<typeof rulesFor>>;

const codeTaken = (code: string) => (error: unknown) => {
  if (uniqueViolation(error) === 'pms_properties_org_code_key') {
    throw fail('TAKEN', `Another property has the code ${code}`, { field: 'code' });
  }

  throw error;
};

const FILTER: FilterFields = {
  'subject.name': { expr: properties.name, type: 'text' },
  'subject.code': { expr: properties.code, type: 'text' },
  'subject.type': { expr: properties.type, type: 'select' },
  'subject.status': { expr: properties.status, type: 'select' },
  'subject.city': { expr: properties.city, type: 'text' },
  'subject.country': { expr: properties.country, type: 'text' },
  'subject.currency': { expr: properties.currency, type: 'text' },
  'subject.createdAt': { expr: properties.createdAt, type: 'date' },
};

const list = reads(POS_READS)
  .route({
    summary:
      'List properties with the number of rooms: all rooms (rooms) and those for sale (sellableRooms); paged newest first when a limit or cursor is set',
  })
  .input(Narrow.extend(OptionalPage.shape).default({}))
  .output(
    pageOutput(Property.extend({ rooms: z.int(), sellableRooms: z.int() })).partial({
      nextCursor: true,
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const paged = input.limit !== undefined || input.cursor !== undefined;

    const counts = roomCountsBy(tx, rooms.propertyId);

    const query = tx
      .select({ ...columns, ...countsOf(counts) })
      .from(properties)
      .leftJoin(counts, eq(counts.ownerId, properties.id))
      .where(
        and(
          input.cursor
            ? sql`(${properties.createdAt}, ${properties.id}) < (select p.created_at, p.id from pms_properties p where p.id = ${input.cursor})`
            : undefined,
          narrowed(input, {
            fields: FILTER,
            search: [properties.name, properties.code, properties.city],
            userId: member.userId,
          }),
          accessibleProperties(await accessOf(tx, member)),
        ),
      );

    if (!paged) {
      const items = await query.orderBy(asc(properties.status), asc(properties.name));

      return { items };
    }

    const limit = input.limit ?? 50;
    const total = await firstPageTotal(tx, input.cursor, query);

    const rows = await query
      .orderBy(desc(properties.createdAt), desc(properties.id))
      .limit(limit + 1);

    const page = pageOf(rows, limit);

    return { ...page, ...total };
  });

const get = reads(PERMISSIONS.view)
  .use(inProperty('id'))
  .route({ summary: 'Get one property by id' })
  .input(z.object({ id: Id }))
  .output(Property)
  .handler(async ({ input, context: { tx } }) => loadProperty(tx, input.id));

/**
 * A new property, and its website on the portal the member chose: a portal made in Settings ›
 * Portals, a new one, or none yet. Core is called outside the property's transaction; a portal
 * that fails after the property exists is logged, and Settings › Website API offers it again.
 */
const create = callsCore(PERMISSIONS.propertyManage)
  .use(acrossProperties)
  .route({
    summary:
      'Create a property (IANA time zone, currency code) and optionally link its website to a core portal',
  })
  .input(Fields.extend({ portal: PortalChoice.optional() }))
  .output(Property)
  .handler(async ({ input: { portal, ...fields }, context: { member } }) => {
    if (portal?.kind === 'existing') await freePortal(member.orgId, portal.portalId);

    const { property, website } = await withOrg(member.orgId, async (tx) => {
      await assertPlanRoom(tx, member, 'property');

      const [saved] = await tx
        .insert(properties)
        .values({ ...fields, orgId: member.orgId, createdBy: member.userId })
        .returning(columns)
        .catch(codeTaken(fields.code));

      const made = found(saved, 'property');

      await tx.insert(propertySettings).values({ orgId: member.orgId, propertyId: made.id });

      await publishChange(tx, member, {
        entityType: 'property',
        entityId: made.id,
        summary: summary('{{name}} was added', { name: made.name }),
      });

      return {
        property: made,
        website: portal ? await websiteRow(tx, member.orgId, made.id) : null,
      };
    });

    if (!portal || !website) return property;

    try {
      const portalId = await joinPortal(member.orgId, website, portal);

      await withOrg(member.orgId, (tx) => keepPortal(tx, member, property.id, portalId));
    } catch (error) {
      logger.warn(
        { err: error, orgId: member.orgId, propertyId: property.id, portal: portal.kind },
        'property created without its portal',
      );
    }

    return property;
  });

const update = writes(PERMISSIONS.propertyManage)
  .use(inProperty('id'))
  .route({
    summary:
      "Change a property's details; the currency changes only while nothing uses the old one",
  })
  .input(Fields.partial().extend({ id: Id }).refine(changesSomething('id'), NOTHING_TO_CHANGE))
  .output(Property)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    if (fields.currency)
      await assertCurrencyFree(tx, await loadProperty(tx, id, 'update'), fields.currency);

    const [saved] = await tx
      .update(properties)
      .set(fields)
      .where(eq(properties.id, id))
      .returning(columns)
      .catch(codeTaken(fields.code ?? ''));

    const property = found(saved, 'property');

    await publishChange(tx, member, {
      entityType: 'property',
      entityId: property.id,
      summary: summary('{{name}} was changed', { name: property.name }),
      changes: fields,
    });

    return property;
  });

const setArchived = writes(PERMISSIONS.propertyManage)
  .use(inProperty('id'))
  .route({
    summary:
      'Archive a property with no current or upcoming reservations so it takes no new ones, or restore it',
  })
  .input(z.object({ id: Id, archived: z.boolean() }))
  .output(Property)
  .handler(async ({ input, context: { tx, member } }) => {
    if (input.archived) await assertNothingAhead(tx, await loadProperty(tx, input.id));

    const [saved] = await tx
      .update(properties)
      .set({
        status: input.archived ? 'archived' : 'active',
        archivedAt: input.archived ? new Date() : null,
      })
      .where(eq(properties.id, input.id))
      .returning(columns);

    const property = found(saved, 'property');

    await recordAudit(tx, {
      orgId: member.orgId,
      userId: member.userId,
      action: input.archived ? 'pms.property.archived' : 'pms.property.restored',
      targetType: 'property',
      targetId: property.id,
      targetLabel: property.name,
    });

    await publishChange(tx, member, {
      entityType: 'property',
      entityId: property.id,
      summary: summary(input.archived ? '{{name}} was archived' : '{{name}} was restored', {
        name: property.name,
      }),
      changes: { status: property.status },
    });

    return property;
  });

export const propertyProcedures = { list, get, create, update, setArchived };
