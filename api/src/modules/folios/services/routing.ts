import { and, asc, eq, isNotNull, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { type CHARGE_ROUTES, folios } from '#/db/schema/folios.ts';
import { folioColumns, type FolioRow } from '../models/model.ts';

export type ChargeRoute = (typeof CHARGE_ROUTES)[number];

/**
 * Where a charge meant for a stay's main folio lands: the open split folio of that stay routed to
 * take charges of this kind, or the main folio itself. A group master folio and a folio staff
 * picked by hand keep the charge.
 */
export const routed = async (tx: Tx, folio: FolioRow, route: ChargeRoute) => {
  if (!folio.reservationId || folio.name !== null) return folio;

  const [split] = await tx
    .select(folioColumns)
    .from(folios)
    .where(
      and(
        eq(folios.reservationId, folio.reservationId),
        isNotNull(folios.name),
        eq(folios.status, 'open'),
        sql`${route} = any(${folios.routes})`,
      ),
    )
    .orderBy(asc(folios.createdAt))
    .limit(1)
    .for('update');

  return split ?? folio;
};

/** Every folio of a stay, the main one first. */
export const stayFolios = (tx: Tx, reservationId: string) =>
  tx
    .select(folioColumns)
    .from(folios)
    .where(eq(folios.reservationId, reservationId))
    .orderBy(sql`${folios.name} is not null`, asc(folios.createdAt));
