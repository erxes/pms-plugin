import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { rooms } from '#/db/schema/property.ts';
import { reads } from '#/orpc.ts';
import { narrowed } from '#/modules/listFilter.ts';
import { booker, ReservationListed, selectListed } from '#/modules/reservations/models/model.ts';
import { customers } from '#/db/schema/customers.ts';

/** What staff taking an order need of a stay: who, which room, and whose menu. */
const InHouse = ReservationListed.pick({
  id: true,
  number: true,
  propertyId: true,
  roomNumber: true,
  guestName: true,
  customerName: true,
});

/**
 * Guests in the house, for whoever takes a service order: found by room, name or reservation
 * number. Service staff have no other view of reservations.
 */
export const inHouse = reads(PERMISSIONS.serviceWork)
  .route({
    summary:
      'Find checked-in stays by room, guest name or reservation number, to take a service order for',
  })
  .input(
    z.object({
      search: z.string().trim().max(200).optional(),
      limit: z.int().min(1).max(50).default(20),
    }),
  )
  .output(z.array(InHouse))
  .handler(async ({ input, context: { tx, member } }) => {
    const rows = await selectListed(tx)
      .where(
        and(
          eq(reservations.status, 'checked_in'),
          narrowed(input, {
            fields: {},
            search: [reservations.number, rooms.number, booker.name, customers.name],
            userId: member.userId,
          }),
        ),
      )
      .orderBy(asc(rooms.number), asc(reservations.id))
      .limit(input.limit);

    return rows.map(({ id, number, propertyId, roomNumber, guestName, customerName }) => ({
      id,
      number,
      propertyId,
      roomNumber,
      guestName,
      customerName,
    }));
  });
