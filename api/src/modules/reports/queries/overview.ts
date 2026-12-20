import { and, count, eq, inArray, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { housekeepingTasks, maintenanceOrders } from '#/db/schema/operations.ts';
import { reservations } from '#/db/schema/reservations.ts';

// What the overview counts besides money: reservations by a condition and the open work.

export const reservationsWhere = (tx: Tx, propertyId: string, where: ReturnType<typeof and>) =>
  tx
    .select({ count: count() })
    .from(reservations)
    .where(and(eq(reservations.propertyId, propertyId), where))
    .then((rows) => rows[0]?.count ?? 0);

export const openWork = async (tx: Tx, propertyId: string, today: string) => {
  const [tasks] = await tx
    .select({ count: count() })
    .from(housekeepingTasks)
    .where(
      and(
        eq(housekeepingTasks.propertyId, propertyId),
        inArray(housekeepingTasks.status, ['open', 'in_progress', 'awaiting_inspection']),
      ),
    );

  const [orders] = await tx
    .select({
      count: count(),
      overdue:
        sql<number>`count(*) filter (where ${maintenanceOrders.plannedEnd} < ${today}::date)`.mapWith(
          Number,
        ),
    })
    .from(maintenanceOrders)
    .where(
      and(
        eq(maintenanceOrders.propertyId, propertyId),
        inArray(maintenanceOrders.status, ['open', 'in_progress']),
      ),
    );

  return {
    housekeepingOpen: tasks?.count ?? 0,
    maintenanceOpen: orders?.count ?? 0,
    maintenanceOverdue: orders?.overdue ?? 0,
  };
};
