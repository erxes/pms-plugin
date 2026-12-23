import { and, asc, eq, isNull, lte } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { reservations } from '#/db/schema/reservations.ts';
import type { ReservationRow } from '#/modules/reservations/models/model.ts';

/**
 * A property's confirmed reservations due in by a day whom the desk never checked in, at most
 * `limit` of them. They come by id, so callers that lock them in turn never wait on each other.
 */
export const dueArrivals = (
  tx: Tx,
  { propertyId, day }: { propertyId: string; day: string },
  limit?: number,
) => {
  const query = tx
    .select({ id: reservations.id })
    .from(reservations)
    .where(
      and(
        eq(reservations.propertyId, propertyId),
        eq(reservations.status, 'confirmed'),
        lte(reservations.checkIn, day),
        isNull(reservations.archivedAt),
      ),
    )
    .orderBy(asc(reservations.id))
    .$dynamic();

  return limit === undefined ? query : query.limit(limit);
};

/** Whether a locked reservation is still due in by the day, as `dueArrivals` found it. */
export const stillDue = (reservation: ReservationRow, day: string) =>
  reservation.status === 'confirmed' &&
  reservation.archivedAt === null &&
  reservation.checkIn <= day;
