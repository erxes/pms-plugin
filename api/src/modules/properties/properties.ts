import type { PluginMember } from '@erxes/plugin-sdk';
import { asc, eq, getTableColumns, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, uniqueViolation } from '#/db/client.ts';
import { publishChange, recordAudit } from '#/db/outbox.ts';
import { properties, PROPERTY_TYPES } from '#/db/schema/property.ts';
import { isTimezone, todayIn } from '#/lib/dates.ts';
import { reads, writes } from '#/orpc.ts';
import { type FilterFields, Narrow, narrowed } from '../listFilter.ts';
import { settingsOf } from '../settings/settings.ts';
import {
  Code,
  conflict,
  Currency,
  Email,
  found,
  Id,
  Labels,
  Name,
  Percent,
  Short,
  Text,
  TimeOfDay,
} from '../shared.ts';

const { orgId, ...columns } = getTableColumns(properties);

export type PropertyRow = Omit<typeof properties.$inferSelect, 'orgId'>;

const Property = createSelectSchema(properties).omit({ orgId: true });

const Timezone = z
  .string()
  .trim()
  .max(60)
  .refine(isTimezone, 'an IANA zone such as Asia/Ulaanbaatar');

const Fields = z.object({
  code: Code,
  name: Name,
  type: z.enum(PROPERTY_TYPES).default('hotel'),
  description: Text.default(''),
  address: Short.default(''),
  city: Short.default(''),
  country: Short.default(''),
  phone: Short.default(''),
  email: Email.default(''),
  timezone: Timezone,
  currency: Currency,
  amenities: Labels.default([]),
  policies: Text.default(''),
  holdMinutes: z
    .int()
    .min(1)
    .max(60 * 24 * 14)
    .nullable()
    .default(null),
  checkInTime: TimeOfDay.nullable().default(null),
  checkOutTime: TimeOfDay.nullable().default(null),
  taxPercent: Percent.nullable().default(null),
  taxIncluded: z.boolean().nullable().default(null),
  requireInspection: z.boolean().nullable().default(null),
});

export const loadProperty = async (tx: Tx, id: string) =>
  found(
    (await tx.select(columns).from(properties).where(eq(properties.id, id)))[0],
    'No such property',
  );

export const openProperty = async (tx: Tx, id: string) => {
  const property = await loadProperty(tx, id);

  if (property.status === 'archived') {
    throw conflict(`${property.name} is archived: it takes no new reservations`);
  }

  return property;
};

export const rulesFor = async (tx: Tx, member: PluginMember, property: PropertyRow) => {
  const defaults = await settingsOf(tx, member.orgId);

  return {
    ...defaults,
    holdMinutes: property.holdMinutes ?? defaults.holdMinutes,
    checkInTime: property.checkInTime ?? defaults.checkInTime,
    checkOutTime: property.checkOutTime ?? defaults.checkOutTime,
    taxPercent: property.taxPercent ?? defaults.taxPercent,
    taxIncluded: property.taxIncluded ?? defaults.taxIncluded,
    requireInspection: property.requireInspection ?? defaults.requireInspection,
    today: todayIn(property.timezone),
  };
};

export type Rules = Awaited<ReturnType<typeof rulesFor>>;

const codeTaken = (code: string) => (error: unknown) => {
  if (uniqueViolation(error) === 'pms_properties_org_code_key') {
    throw conflict(`Another property has the code ${code}`, { code: 'CODE_TAKEN' });
  }

  throw error;
};

const FILTER: FilterFields = {
  'subject.name': { column: properties.name, type: 'text' },
  'subject.code': { column: properties.code, type: 'text' },
  'subject.type': { column: properties.type, type: 'select' },
  'subject.status': { column: properties.status, type: 'select' },
  'subject.city': { column: properties.city, type: 'text' },
  'subject.country': { column: properties.country, type: 'text' },
  'subject.currency': { column: properties.currency, type: 'text' },
  'subject.createdAt': { column: properties.createdAt, type: 'date' },
};

const list = reads(PERMISSIONS.view)
  .input(Narrow.default({}))
  .output(
    z.object({
      items: z.array(Property.extend({ rooms: z.int(), sellableRooms: z.int() })),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => ({
    items: await tx
      .select({
        ...columns,
        rooms: sql<number>`(select count(*)::int from pms_rooms r where r.property_id = "pms_properties"."id")`,
        sellableRooms: sql<number>`(select count(*)::int from pms_rooms r where r.property_id = "pms_properties"."id" and r.sellable)`,
      })
      .from(properties)
      .where(
        narrowed(input, {
          fields: FILTER,
          search: [properties.name, properties.code, properties.city],
          userId: member.userId,
        }),
      )
      .orderBy(asc(properties.status), asc(properties.name)),
  }));

const get = reads(PERMISSIONS.view)
  .input(z.object({ id: Id }))
  .output(Property)
  .handler(async ({ input, context: { tx } }) => loadProperty(tx, input.id));

const create = writes(PERMISSIONS.propertyManage)
  .input(Fields)
  .output(Property)
  .handler(async ({ input, context: { tx, member } }) => {
    const [saved] = await tx
      .insert(properties)
      .values({ ...input, orgId: member.orgId, createdBy: member.userId })
      .returning(columns)
      .catch(codeTaken(input.code));

    const property = found(saved, 'The property was not saved');

    await publishChange(tx, member, {
      entityType: 'property',
      entityId: property.id,
      summary: `${property.name} was added`,
    });

    return property;
  });

const update = writes(PERMISSIONS.propertyManage)
  .input(Fields.partial().extend({ id: Id }))
  .output(Property)
  .handler(async ({ input: { id, ...fields }, context: { tx, member } }) => {
    const [saved] = await tx
      .update(properties)
      .set(fields)
      .where(eq(properties.id, id))
      .returning(columns)
      .catch(codeTaken(fields.code ?? ''));

    const property = found(saved, 'No such property');

    await publishChange(tx, member, {
      entityType: 'property',
      entityId: property.id,
      summary: `${property.name} was changed`,
      changes: fields,
    });

    return property;
  });

const setArchived = writes(PERMISSIONS.propertyManage)
  .input(z.object({ id: Id, archived: z.boolean() }))
  .output(Property)
  .handler(async ({ input, context: { tx, member } }) => {
    const [saved] = await tx
      .update(properties)
      .set({
        status: input.archived ? 'archived' : 'active',
        archivedAt: input.archived ? new Date() : null,
      })
      .where(eq(properties.id, input.id))
      .returning(columns);

    const property = found(saved, 'No such property');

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
      summary: `${property.name} was ${input.archived ? 'archived' : 'restored'}`,
      changes: { status: property.status },
    });

    return property;
  });

export const propertyProcedures = { list, get, create, update, setArchived };
