import { eq, inArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { housekeepingTasks, maintenanceOrders } from '#/db/schema/operations.ts';
import { properties, roomBlocks, rooms, roomTypes } from '#/db/schema/property.ts';
import { ratePlans } from '#/db/schema/rates.ts';
import { holds } from '#/db/schema/reservations.ts';
import { outletHalls, outletItems, outlets, outletTables } from '#/db/schema/restaurant.ts';
import { services } from '#/db/schema/services.ts';
import { sitePlans } from '#/db/schema/sitePlan.ts';
import { websiteAccess } from '#/db/schema/website.ts';
import { removePropertyNotes } from '#/modules/notes/services/notes.ts';

/**
 * Deletes a property with its setup: housekeeping and maintenance, unexpired holds, rate plans
 * (their rates go with them), room blocks, the site plan, rooms (their places go with them), room
 * types, services, outlets with their menus, halls and tables, and its website row. The caller has refused one with reservations, stays,
 * folios, service orders, checks or table bookings (`assertNoHistory`), so nothing a guest or the books need is lost. The
 * foreign keys keep the order: what points at a room or room type goes before it.
 */
export const removeProperty = async (tx: Tx, propertyId: string) => {
  const ofProperty = tx
    .select({ id: rooms.id })
    .from(rooms)
    .where(eq(rooms.propertyId, propertyId));

  await tx.delete(housekeepingTasks).where(eq(housekeepingTasks.propertyId, propertyId));
  await tx.delete(maintenanceOrders).where(eq(maintenanceOrders.propertyId, propertyId));
  await tx.delete(holds).where(eq(holds.propertyId, propertyId));
  await tx.delete(ratePlans).where(eq(ratePlans.propertyId, propertyId));
  await tx.delete(roomBlocks).where(inArray(roomBlocks.roomId, ofProperty));
  await tx.delete(sitePlans).where(eq(sitePlans.propertyId, propertyId));
  await tx.delete(rooms).where(eq(rooms.propertyId, propertyId));
  await tx.delete(roomTypes).where(eq(roomTypes.propertyId, propertyId));
  await tx.delete(services).where(eq(services.propertyId, propertyId));

  const ofOutlets = tx
    .select({ id: outlets.id })
    .from(outlets)
    .where(eq(outlets.propertyId, propertyId));

  await tx.delete(outletItems).where(inArray(outletItems.outletId, ofOutlets));
  // Tables stand in halls, so they go first.
  await tx.delete(outletTables).where(inArray(outletTables.outletId, ofOutlets));
  await tx.delete(outletHalls).where(inArray(outletHalls.outletId, ofOutlets));
  await tx.delete(outlets).where(eq(outlets.propertyId, propertyId));
  await tx.delete(websiteAccess).where(eq(websiteAccess.propertyId, propertyId));
  await tx.delete(properties).where(eq(properties.id, propertyId));
  await removePropertyNotes(tx, propertyId);
};
