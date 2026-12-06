import { and, asc, eq, type SQL, sql } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { Tx } from '#/db/client.ts';
import type { Entity, EntityType } from '#/db/outbox.ts';
import { channelBookings } from '#/db/schema/channelBookings.ts';
import { channelConnections } from '#/db/schema/channels.ts';
import { checks } from '#/db/schema/checks.ts';
import { customers } from '#/db/schema/customers.ts';
import { folios } from '#/db/schema/folios.ts';
import { housekeepingTasks, maintenanceOrders } from '#/db/schema/operations.ts';
import { pricingRules } from '#/db/schema/pricing.ts';
import { properties, rooms, roomTypes } from '#/db/schema/property.ts';
import { ratePlans, rateRestrictions } from '#/db/schema/rates.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { outletHalls, outletItems, outlets } from '#/db/schema/restaurant.ts';
import { services, serviceOrders } from '#/db/schema/services.ts';
import { tableBookings } from '#/db/schema/tableBookings.ts';
import type { SubjectType } from '../models/model.ts';

/** What a note needs of its subject: its property, its name and where its audit entry goes. */
export interface SubjectRecord {
  propertyId: string | null;
  label: string;
  /** The record whose audit trail shows the note's changes. */
  target: Entity;
}

type Found = { propertyId: string | null; label: string; targetId?: string };

/** Finds a record by id; a group, whose id is unique only within a property, `within` it. */
type Finder = (tx: Tx, id: string, within?: string) => PromiseLike<Found[]>;

/** One record of `from` by id, with its property and label. */
const byId =
  (from: PgTable & { id: PgColumn }, propertyId: PgColumn, label: PgColumn | SQL): Finder =>
  (tx, id) =>
    tx
      .select({ propertyId: sql<string>`${propertyId}`, label: sql<string>`${label}` })
      .from(from)
      .where(eq(from.id, id));

const FINDERS: Record<SubjectType, { target: EntityType; find: Finder }> = {
  reservation: {
    target: 'reservation',
    find: byId(reservations, reservations.propertyId, reservations.number),
  },
  group: {
    target: 'reservation',
    find: (tx, id, within) =>
      tx
        .select({
          propertyId: reservations.propertyId,
          label: reservations.groupName,
          targetId: reservations.id,
        })
        .from(reservations)
        .where(
          and(
            eq(reservations.groupId, id),
            within === undefined ? undefined : eq(reservations.propertyId, within),
          ),
        )
        .orderBy(asc(reservations.number))
        .limit(1),
  },
  guest: {
    target: 'guest',
    find: (tx, id) =>
      tx
        .select({ propertyId: sql<null>`null`, label: customers.name })
        .from(customers)
        .where(eq(customers.customerId, id)),
  },
  room: { target: 'room', find: byId(rooms, rooms.propertyId, rooms.number) },
  folio: { target: 'folio', find: byId(folios, folios.propertyId, folios.number) },
  check: { target: 'check', find: byId(checks, checks.propertyId, checks.number) },
  service_order: {
    target: 'service_order',
    find: byId(serviceOrders, serviceOrders.propertyId, serviceOrders.name),
  },
  housekeeping_task: {
    target: 'housekeeping_task',
    find: (tx, id) =>
      tx
        .select({ propertyId: housekeepingTasks.propertyId, label: rooms.number })
        .from(housekeepingTasks)
        .innerJoin(rooms, eq(rooms.id, housekeepingTasks.roomId))
        .where(eq(housekeepingTasks.id, id)),
  },
  maintenance_order: {
    target: 'maintenance_order',
    find: byId(maintenanceOrders, maintenanceOrders.propertyId, maintenanceOrders.number),
  },
  table_booking: {
    target: 'property',
    find: byId(tableBookings, tableBookings.propertyId, tableBookings.guestName),
  },
  channel_booking: {
    target: 'channel',
    find: (tx, id) =>
      tx
        .select({
          propertyId: channelConnections.propertyId,
          label: channelBookings.otaReference,
          targetId: channelConnections.id,
        })
        .from(channelBookings)
        .innerJoin(channelConnections, eq(channelConnections.id, channelBookings.connectionId))
        .where(eq(channelBookings.id, id)),
  },
  property: { target: 'property', find: byId(properties, properties.id, properties.name) },
  room_type: { target: 'room_type', find: byId(roomTypes, roomTypes.propertyId, roomTypes.name) },
  rate_plan: { target: 'rate_plan', find: byId(ratePlans, ratePlans.propertyId, ratePlans.name) },
  rate_restriction: {
    target: 'property',
    find: byId(
      rateRestrictions,
      rateRestrictions.propertyId,
      sql`${rateRestrictions.dateFrom} || ' – ' || ${rateRestrictions.dateTo}`,
    ),
  },
  pricing_rule: {
    target: 'property',
    find: byId(pricingRules, pricingRules.propertyId, pricingRules.name),
  },
  channel: {
    target: 'channel',
    find: (tx, id) =>
      tx
        .select({ propertyId: channelConnections.propertyId, label: properties.name })
        .from(channelConnections)
        .innerJoin(properties, eq(properties.id, channelConnections.propertyId))
        .where(eq(channelConnections.id, id)),
  },
  outlet: { target: 'property', find: byId(outlets, outlets.propertyId, outlets.name) },
  outlet_hall: {
    target: 'property',
    find: (tx, id) =>
      tx
        .select({ propertyId: outlets.propertyId, label: outletHalls.name })
        .from(outletHalls)
        .innerJoin(outlets, eq(outlets.id, outletHalls.outletId))
        .where(eq(outletHalls.id, id)),
  },
  outlet_item: {
    target: 'property',
    find: (tx, id) =>
      tx
        .select({ propertyId: outlets.propertyId, label: outletItems.name })
        .from(outletItems)
        .innerJoin(outlets, eq(outlets.id, outletItems.outletId))
        .where(eq(outletItems.id, id)),
  },
  service: { target: 'property', find: byId(services, services.propertyId, services.name) },
};

/**
 * The subject's record, or undefined when the organisation has no such record. A group is looked
 * for `within` that property when one is given.
 */
export const recordOf = async (
  tx: Tx,
  subject: { type: SubjectType; id: string },
  within?: string,
): Promise<SubjectRecord | undefined> => {
  const { target, find } = FINDERS[subject.type];
  const [row] = await find(tx, subject.id, within);

  if (!row) return undefined;
  const { targetId, ...record } = row;
  const ownId = target === 'property' ? (record.propertyId ?? subject.id) : subject.id;

  return { ...record, target: { entityType: target, entityId: targetId ?? ownId } };
};
