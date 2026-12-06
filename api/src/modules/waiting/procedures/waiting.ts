import { and, eq, inArray, lte, or } from 'drizzle-orm';
import { z } from 'zod';
import { type Permission, PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { channelBookings } from '#/db/schema/channelBookings.ts';
import { channelConnections } from '#/db/schema/channels.ts';
import { housekeepingTasks, maintenanceOrders } from '#/db/schema/operations.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { serviceOrders } from '#/db/schema/services.ts';
import { Id } from '#/lib/validation.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { openOrderStatus } from '#/modules/services/models/model.ts';
import { todayIn } from '#/lib/dates.ts';
import { reads } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';

/** A count the member may see, or null when the page it belongs to is closed to them. */
const Waiting = z.number().int().nonnegative().nullable();

/** OTA bookings that could not be applied, and connections that keep failing. */
const channelsWaiting = async (tx: Tx, propertyId: string) => {
  const connections = tx
    .select({ id: channelConnections.id })
    .from(channelConnections)
    .where(eq(channelConnections.propertyId, propertyId));

  const attention = await tx.$count(
    channelBookings,
    and(
      inArray(channelBookings.connectionId, connections),
      eq(channelBookings.state, 'needs_attention'),
    ),
  );

  const failing = await tx.$count(
    channelConnections,
    and(eq(channelConnections.propertyId, propertyId), eq(channelConnections.status, 'failing')),
  );

  return attention + failing;
};

/** What waits for staff at one property: the numbers the sidebar shows beside its pages. */
const counts = reads(PERMISSIONS.view)
  .use(inProperty())
  .route({
    summary:
      'Count what waits at a property today: arrivals and departures due, open tasks, work and service orders, OTA bookings to fix',
  })
  .input(z.object({ propertyId: Id }))
  .output(
    z.object({
      frontDesk: Waiting,
      housekeeping: Waiting,
      maintenance: Waiting,
      serviceOrders: Waiting,
      channels: Waiting,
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
        tx.$count(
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
        tx.$count(
          housekeepingTasks,
          and(
            eq(housekeepingTasks.propertyId, property.id),
            inArray(housekeepingTasks.status, ['open', 'in_progress', 'awaiting_inspection']),
          ),
        ),
      ),
      maintenance: await ifAllowed(PERMISSIONS.maintenanceView, () =>
        tx.$count(
          maintenanceOrders,
          and(
            eq(maintenanceOrders.propertyId, property.id),
            inArray(maintenanceOrders.status, ['open', 'in_progress']),
          ),
        ),
      ),
      serviceOrders: await ifAllowed(PERMISSIONS.serviceView, () =>
        tx.$count(serviceOrders, and(eq(serviceOrders.propertyId, property.id), openOrderStatus())),
      ),
      channels: await ifAllowed(PERMISSIONS.channelView, () => channelsWaiting(tx, property.id)),
    };
  });

export const waitingProcedures = { counts };
