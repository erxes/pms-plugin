import { and, count, eq, inArray, lte, or, type SQL } from 'drizzle-orm';
import type { PgTable } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { type Permission, PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { housekeepingTasks, maintenanceOrders } from '#/db/schema/operations.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { serviceOrders } from '#/db/schema/services.ts';
import { Id } from '#/lib/validation.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { todayIn } from '#/lib/dates.ts';
import { reads } from '#/orpc.ts';

const countOf = async (tx: Tx, from: PgTable, where: SQL | undefined) => {
  const [row] = await tx.select({ count: count() }).from(from).where(where);

  return row?.count ?? 0;
};

/** A count the member may see, or null when the page it belongs to is closed to them. */
const Waiting = z.number().int().nonnegative().nullable();

/** What waits for staff at one property: the numbers the sidebar shows beside its pages. */
const counts = reads(PERMISSIONS.view)
  .input(z.object({ propertyId: Id }))
  .output(
    z.object({
      frontDesk: Waiting,
      housekeeping: Waiting,
      maintenance: Waiting,
      serviceOrders: Waiting,
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const property = await loadProperty(tx, input.propertyId);
    const today = todayIn(property.timezone);

    const ifAllowed = (action: Permission, total: () => Promise<number>) =>
      member.can(action) ? total() : Promise.resolve(null);

    return {
      // Arrivals due today or earlier, and guests whose last night has passed.
      frontDesk: await ifAllowed(PERMISSIONS.reservationView, () =>
        countOf(
          tx,
          reservations,
          and(
            eq(reservations.propertyId, property.id),
            or(
              and(eq(reservations.status, 'confirmed'), lte(reservations.checkIn, today)),
              and(eq(reservations.status, 'checked_in'), lte(reservations.checkOut, today)),
            ),
          ),
        ),
      ),
      housekeeping: await ifAllowed(PERMISSIONS.housekeepingView, () =>
        countOf(
          tx,
          housekeepingTasks,
          and(
            eq(housekeepingTasks.propertyId, property.id),
            inArray(housekeepingTasks.status, ['open', 'in_progress', 'awaiting_inspection']),
          ),
        ),
      ),
      maintenance: await ifAllowed(PERMISSIONS.maintenanceView, () =>
        countOf(
          tx,
          maintenanceOrders,
          and(
            eq(maintenanceOrders.propertyId, property.id),
            inArray(maintenanceOrders.status, ['open', 'in_progress']),
          ),
        ),
      ),
      serviceOrders: await ifAllowed(PERMISSIONS.serviceView, () =>
        countOf(
          tx,
          serviceOrders,
          and(
            eq(serviceOrders.propertyId, property.id),
            inArray(serviceOrders.status, ['requested', 'accepted']),
          ),
        ),
      ),
    };
  });

export const waitingProcedures = { counts };
