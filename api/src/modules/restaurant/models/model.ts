import { and, asc, eq, getTableColumns, inArray, sql } from 'drizzle-orm';
import { waitsForPlace } from '#/modules/stock/places.ts';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { customers } from '#/db/schema/customers.ts';
import { folios } from '#/db/schema/folios.ts';
import { properties, rooms } from '#/db/schema/property.ts';
import { reservationGuests, reservations } from '#/db/schema/reservations.ts';
import { outletHalls, outletItems, outlets, outletTables } from '#/db/schema/restaurant.ts';
import { checkLines, checks } from '#/db/schema/checks.ts';
import { DescribedTranslations, NamedTranslations } from '#/lib/translations.ts';
import { websiteAccess } from '#/db/schema/website.ts';
import { fail, found } from '#/lib/errors.ts';

const { orgId: _outletOrg, ...outletColumns } = getTableColumns(outlets);
const { orgId: _itemOrg, syncedAt: _synced, ...itemColumns } = getTableColumns(outletItems);
const { orgId: _checkOrg, ...checkColumns } = getTableColumns(checks);
const { orgId: _lineOrg, ...lineColumns } = getTableColumns(checkLines);
const { orgId: _tableOrg, ...tableColumns } = getTableColumns(outletTables);

/** How many of a dish a check line holds. */
export const LineQuantity = z.int().min(1).max(999);

export { lineColumns };

/** A table of an outlet, with the name of the hall it stands in. */
export const OutletTable = createSelectSchema(outletTables)
  .omit({ orgId: true })
  .extend({ hallName: z.string() });

/** An outlet's tables in use, hall by hall, then top to bottom and left to right. */
export const tablesOf = (tx: Tx, outletId: string) =>
  tx
    .select({ ...tableColumns, hallName: outletHalls.name })
    .from(outletTables)
    .innerJoin(outletHalls, eq(outletHalls.id, outletTables.hallId))
    .where(and(eq(outletTables.outletId, outletId), eq(outletTables.active, true)))
    .orderBy(
      asc(outletHalls.sort),
      asc(outletHalls.createdAt),
      asc(outletTables.y),
      asc(outletTables.x),
      asc(outletTables.name),
    );

/**
 * An outlet with its property's name, the currency its menu is priced in and the domain of its
 * property's website, where a table's QR code opens the menu; empty when none is set.
 */
export const Outlet = createSelectSchema(outlets, { translations: NamedTranslations })
  .omit({ orgId: true })
  .extend({
    propertyName: z.string(),
    currency: z.string(),
    timezone: z.string(),
    siteDomain: z.string(),
    /** No branch or department while another outlet names one: it sells no goods until given one. */
    needsPlace: z.boolean(),
  });

export const selectOutlets = (tx: Tx) =>
  tx
    .select({
      ...outletColumns,
      propertyName: properties.name,
      currency: properties.currency,
      timezone: properties.timezone,
      siteDomain: sql<string>`coalesce(${websiteAccess.domain}, '')`,
      needsPlace: waitsForPlace,
    })
    .from(outlets)
    .innerJoin(properties, eq(properties.id, outlets.propertyId))
    .leftJoin(websiteAccess, eq(websiteAccess.propertyId, outlets.propertyId));

export const loadOutlet = async (tx: Tx, id: string) =>
  found((await selectOutlets(tx).where(eq(outlets.id, id)))[0], 'outlet');

/** A menu line with the outlet and property it sells at, and their currency. */
export const OutletItem = createSelectSchema(outletItems, { translations: DescribedTranslations })
  .omit({ orgId: true, syncedAt: true })
  .extend({
    currency: z.string(),
    outletName: z.string(),
    propertyId: z.string(),
    propertyName: z.string(),
  });

export const selectItems = (tx: Tx) =>
  tx
    .select({
      ...itemColumns,
      currency: properties.currency,
      outletName: outlets.name,
      propertyId: outlets.propertyId,
      propertyName: properties.name,
    })
    .from(outletItems)
    .innerJoin(outlets, eq(outlets.id, outletItems.outletId))
    .innerJoin(properties, eq(properties.id, outlets.propertyId));

/** The menu lines of a property's outlets. */
export const inPropertyOf = (tx: Tx, propertyId: string) =>
  inArray(
    outletItems.outletId,
    tx.select({ id: outlets.id }).from(outlets).where(eq(outlets.propertyId, propertyId)),
  );

export const loadItem = async (tx: Tx, id: string) =>
  found((await selectItems(tx).where(eq(outletItems.id, id)))[0], 'outlet_item');

const SUBTOTAL = sql`(select coalesce(sum(l.quantity * l.unit_price), 0) from pms_check_lines l
  where l.check_id = ${checks.id})`;

/** The lines' sum before tax, as SQL. */
export const subtotalSql = sql<number>`${SUBTOTAL}::bigint`.mapWith(Number);

/** What the check's discount takes off the lines, before tax, as SQL. */
export const discountSql = sql<number>`(case ${checks.discountKind}
  when 'percent' then round(${SUBTOTAL} * ${checks.discountValue} / 100.0)
  when 'amount' then least(${checks.discountValue}, ${SUBTOTAL})
  else 0 end)::bigint`.mapWith(Number);

const linesIn = (status: string) =>
  sql<number>`(select count(*) from pms_check_lines l where l.check_id = ${checks.id}
    and l.status = ${status})::int`.mapWith(Number);

/**
 * A check with where it is, what it adds up to before tax (`subtotal`, less `discount` is
 * `total`), how many lines wait to go to the kitchen (`unsent`) or wait at the pass (`ready`), and
 * the stay or the walk-in folio it closed on. Its reservation, room and guest are the stay it
 * charged, else the room service guest it goes to.
 */
export const Check = createSelectSchema(checks).omit({ orgId: true }).extend({
  outletName: z.string(),
  propertyName: z.string(),
  currency: z.string(),
  timezone: z.string(),
  subtotal: z.int(),
  discount: z.int(),
  total: z.int(),
  unsent: z.int(),
  ready: z.int(),
  reservationNumber: z.string().nullable(),
  roomNumber: z.string().nullable(),
  guestName: z.string().nullable(),
  folioNumber: z.string().nullable(),
});

export const selectChecks = (tx: Tx) =>
  tx
    .select({
      ...checkColumns,
      outletName: outlets.name,
      propertyName: properties.name,
      currency: properties.currency,
      timezone: properties.timezone,
      subtotal: subtotalSql,
      discount: discountSql,
      total: sql<number>`(${subtotalSql} - ${discountSql})::bigint`.mapWith(Number),
      unsent: linesIn('new'),
      ready: linesIn('ready'),
      reservationNumber: reservations.number,
      roomNumber: rooms.number,
      guestName: customers.name,
      folioNumber: folios.number,
    })
    .from(checks)
    .innerJoin(outlets, eq(outlets.id, checks.outletId))
    .innerJoin(properties, eq(properties.id, checks.propertyId))
    .leftJoin(
      reservations,
      eq(reservations.id, sql`coalesce(${checks.reservationId}, ${checks.roomReservationId})`),
    )
    .leftJoin(rooms, eq(rooms.id, reservations.roomId))
    .leftJoin(
      reservationGuests,
      and(
        eq(reservationGuests.reservationId, reservations.id),
        eq(reservationGuests.isPrimary, true),
      ),
    )
    .leftJoin(customers, eq(customers.customerId, reservationGuests.customerId))
    .leftJoin(folios, eq(folios.id, checks.folioId));

export const loadCheck = async (tx: Tx, id: string) =>
  found((await selectChecks(tx).where(eq(checks.id, id)))[0], 'check');

export const CheckLine = createSelectSchema(checkLines).omit({ orgId: true, baseUnitPrice: true });

export const linesOf = (tx: Tx, checkId: string) =>
  tx
    .select(lineColumns)
    .from(checkLines)
    .where(eq(checkLines.checkId, checkId))
    .orderBy(asc(checkLines.createdAt), asc(checkLines.id));

/** Locks an open check to change it: a closed or void one is the books' and stays as it is. */
export const lockOpenCheck = async (tx: Tx, id: string) => {
  const check = found(
    (await tx.select(checkColumns).from(checks).where(eq(checks.id, id)).for('update'))[0],
    'check',
  );

  if (check.status !== 'open') {
    throw fail('WRONG_STATUS', `Check ${check.number} is ${check.status}`, {
      status: check.status,
    });
  }

  return check;
};
