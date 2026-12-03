import { and, asc, eq, inArray, isNull, or, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { folioItems, folios } from '#/db/schema/folios.ts';
import { folioColumns, SYSTEM_SOURCES } from '#/modules/folios/models/model.ts';
import type { ReservationRow } from '#/modules/reservations/models/model.ts';

/** Lock the personal, master and transferred room-charge folios in the order a transfer uses. */
export const lockDepartureFolios = async (tx: Tx, party: ReservationRow[]) => {
  const [first] = party;

  if (!first) return [];
  const ids = party.map((room) => room.id);

  const bills = await tx
    .selectDistinct({ id: folioItems.folioId })
    .from(folioItems)
    .where(
      and(
        isNull(folioItems.voidedAt),
        or(
          and(
            eq(folioItems.sourceType, SYSTEM_SOURCES.roomNight),
            inArray(sql<string>`split_part(${folioItems.sourceId}, ':', 1)`, ids),
          ),
          and(
            eq(folioItems.sourceType, SYSTEM_SOURCES.discount),
            inArray(folioItems.sourceId, ids),
          ),
        ),
      ),
    );

  return tx
    .select(folioColumns)
    .from(folios)
    .where(
      or(
        inArray(folios.reservationId, ids),
        first.groupId
          ? and(eq(folios.propertyId, first.propertyId), eq(folios.groupId, first.groupId))
          : undefined,
        inArray(
          folios.id,
          bills.map((bill) => bill.id),
        ),
      ),
    )
    .orderBy(asc(folios.id))
    .for('update');
};
