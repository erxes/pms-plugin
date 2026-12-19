import { and, eq, sql } from 'drizzle-orm';
import type { PgColumn, PgTable } from 'drizzle-orm/pg-core';
import type { Tx } from '#/db/client.ts';
import { approvals } from '#/db/schema/approvals.ts';
import { channelBookings } from '#/db/schema/channelBookings.ts';
import { channelConnections } from '#/db/schema/channels.ts';
import { checkLines, checks } from '#/db/schema/checks.ts';
import { folioItems, folioPayments, folios } from '#/db/schema/folios.ts';
import { notes } from '#/db/schema/notes.ts';
import { housekeepingTasks, maintenanceOrders } from '#/db/schema/operations.ts';
import { pricingRules } from '#/db/schema/pricing.ts';
import { roomBlocks, rooms, roomTypes } from '#/db/schema/property.ts';
import { ratePlans, rateRestrictions, rates } from '#/db/schema/rates.ts';
import { holds, reservations, stays } from '#/db/schema/reservations.ts';
import { outletHalls, outletItems, outlets } from '#/db/schema/restaurant.ts';
import { serviceOrders, services } from '#/db/schema/services.ts';
import { cashDrawers, drawerShifts } from '#/db/schema/shifts.ts';
import { tableBookings } from '#/db/schema/tableBookings.ts';
import type { RecordKind } from '#/lib/records.ts';

/** Every kind of record a property owns, which a by-id procedure is guarded by (`ofRecord`). */
export const OWNED_KINDS = [
  'roomType',
  'room',
  'roomBlock',
  'ratePlan',
  'rate',
  'restriction',
  'pricingRule',
  'hold',
  'reservation',
  'group',
  'stay',
  'note',
  'folio',
  'folioItem',
  'payment',
  'housekeepingTask',
  'maintenanceOrder',
  'service',
  'serviceOrder',
  'outlet',
  'hall',
  'item',
  'check',
  'checkLine',
  'tableBooking',
  'connection',
  'channelBooking',
  'drawer',
  'shift',
  'approval',
] as const;

export type OwnedKind = (typeof OWNED_KINDS)[number];

/** What `NOT_FOUND` names for each kind, as the procedures that load it name it. */
export const MISSING: Record<OwnedKind, RecordKind> = {
  roomType: 'room_type',
  room: 'room',
  roomBlock: 'block',
  ratePlan: 'rate_plan',
  rate: 'price',
  restriction: 'restriction',
  pricingRule: 'price',
  hold: 'hold',
  reservation: 'reservation',
  // The group procedures name a missing group as a missing reservation.
  group: 'reservation',
  stay: 'stay',
  note: 'note',
  folio: 'folio',
  folioItem: 'charge',
  payment: 'payment',
  housekeepingTask: 'task',
  maintenanceOrder: 'maintenance_order',
  service: 'service',
  serviceOrder: 'service_order',
  outlet: 'outlet',
  hall: 'outlet_hall',
  item: 'outlet_item',
  check: 'check',
  checkLine: 'check_line',
  tableBooking: 'table_booking',
  connection: 'channel_connection',
  channelBooking: 'channel_booking',
  drawer: 'cash_drawer',
  shift: 'shift',
  approval: 'approval',
};

/**
 * Kinds whose id is unique only within a property: a group is its reservations' `group_id`, which
 * two properties may share, so it is named by its property and its id together.
 */
export const IN_PROPERTY: ReadonlySet<OwnedKind> = new Set(['group']);

type Lookup = (
  tx: Tx,
  id: string,
  within: string | undefined,
) => PromiseLike<{ propertyId: string | null }[]>;

/** A record that holds its property itself. */
const own =
  (from: PgTable & { id: PgColumn }, propertyId: PgColumn): Lookup =>
  (tx, id) =>
    tx
      .select({ propertyId: sql<string | null>`${propertyId}` })
      .from(from)
      .where(eq(from.id, id));

/** A child row, whose property is its parent's. */
const through =
  (
    from: PgTable & { id: PgColumn },
    parentId: PgColumn,
    parent: PgTable & { id: PgColumn },
    propertyId: PgColumn,
  ): Lookup =>
  (tx, id) =>
    tx
      .select({ propertyId: sql<string>`${propertyId}` })
      .from(from)
      .innerJoin(parent, eq(parent.id, parentId))
      .where(eq(from.id, id));

const LOOKUPS: Record<OwnedKind, Lookup> = {
  roomType: own(roomTypes, roomTypes.propertyId),
  room: own(rooms, rooms.propertyId),
  roomBlock: through(roomBlocks, roomBlocks.roomId, rooms, rooms.propertyId),
  ratePlan: own(ratePlans, ratePlans.propertyId),
  rate: through(rates, rates.ratePlanId, ratePlans, ratePlans.propertyId),
  restriction: own(rateRestrictions, rateRestrictions.propertyId),
  pricingRule: own(pricingRules, pricingRules.propertyId),
  hold: own(holds, holds.propertyId),
  reservation: own(reservations, reservations.propertyId),
  // A group is found only within the property it is named in (`IN_PROPERTY`).
  group: (tx, id, within) =>
    tx
      .select({ propertyId: reservations.propertyId })
      .from(reservations)
      .where(
        and(
          eq(reservations.groupId, id),
          within === undefined ? sql`false` : eq(reservations.propertyId, within),
        ),
      )
      .limit(1),
  stay: own(stays, stays.propertyId),
  note: own(notes, notes.propertyId),
  folio: own(folios, folios.propertyId),
  folioItem: through(folioItems, folioItems.folioId, folios, folios.propertyId),
  payment: through(folioPayments, folioPayments.folioId, folios, folios.propertyId),
  housekeepingTask: own(housekeepingTasks, housekeepingTasks.propertyId),
  maintenanceOrder: own(maintenanceOrders, maintenanceOrders.propertyId),
  service: own(services, services.propertyId),
  serviceOrder: own(serviceOrders, serviceOrders.propertyId),
  outlet: own(outlets, outlets.propertyId),
  hall: through(outletHalls, outletHalls.outletId, outlets, outlets.propertyId),
  item: through(outletItems, outletItems.outletId, outlets, outlets.propertyId),
  check: own(checks, checks.propertyId),
  checkLine: through(checkLines, checkLines.checkId, checks, checks.propertyId),
  tableBooking: own(tableBookings, tableBookings.propertyId),
  connection: own(channelConnections, channelConnections.propertyId),
  channelBooking: through(
    channelBookings,
    channelBookings.connectionId,
    channelConnections,
    channelConnections.propertyId,
  ),
  drawer: own(cashDrawers, cashDrawers.propertyId),
  shift: own(drawerShifts, drawerShifts.propertyId),
  approval: own(approvals, approvals.propertyId),
};

/**
 * The property that owns a record, or undefined when the organisation has no such record. A
 * note on a guest belongs to no property, so it has none either. A kind in `IN_PROPERTY` is
 * looked for `within` that property only, and found nowhere without one.
 */
export const propertyOfRecord = async (
  tx: Tx,
  kind: OwnedKind,
  id: string,
  within?: string,
): Promise<string | undefined> => {
  const [row] = await LOOKUPS[kind](tx, id, within);

  return row?.propertyId ?? undefined;
};
