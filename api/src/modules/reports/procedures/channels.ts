import { and, eq, gte, inArray, lt, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { channelBookings } from '#/db/schema/channelBookings.ts';
import { CHANNELS, reservations } from '#/db/schema/reservations.ts';
import { Day, Id } from '#/lib/validation.ts';
import { reads } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { BOOKERS, bookedBy, periodEnd } from '../queries/daily.ts';

/** A reservation the guest holds, is staying on or has finished: what a channel produced. */
const sold = inArray(reservations.status, ['confirmed', 'checked_in', 'checked_out']);

/** A reservation's share of its OTA booking's commission: its part of the booking's amount. */
const commissionShare = sql`round((${channelBookings.booking}->>'commission')::numeric * ${reservations.totalAmount} / nullif((${channelBookings.booking}->>'amount')::numeric, 0))`;

const ChannelFigures = z.object({
  /** How the reservations were made. */
  channel: z.enum(CHANNELS),
  /** The OTA's code and name, for the reservations a channel manager sent; null for the rest. */
  ota: z.string().nullable(),
  otaName: z.string().nullable(),
  /** The reservations still held or stayed, and their nights. */
  reservations: z.int(),
  nights: z.int(),
  /** In the currency's minor units; the net ADR is after the OTA's commission. */
  revenue: z.number(),
  commission: z.number(),
  adr: z.number(),
  netAdr: z.number(),
  cancelled: z.int(),
  noShows: z.int(),
});

const perNight = (amount: number, nights: number) => (nights > 0 ? Math.round(amount / nights) : 0);

export const channels = reads(PERMISSIONS.reportView)
  .use(inProperty())
  .route({
    summary:
      'Report each sales channel and OTA over YYYY-MM-DD from..to (inclusive, max 366 days) by arrival: reservations, nights, revenue, commission and ADR in minor units, cancellations',
  })
  .input(z.object({ propertyId: Id, from: Day, to: Day, booker: z.enum(BOOKERS).default('all') }))
  .output(z.object({ currency: z.string(), channels: z.array(ChannelFigures) }))
  .handler(async ({ input, context: { tx } }) => {
    const end = periodEnd(input.from, input.to);
    const property = await loadProperty(tx, input.propertyId);

    const rows = await tx
      .select({
        channel: reservations.channel,
        ota: channelBookings.ota,
        otaName: sql<string | null>`max(${channelBookings.booking}->>'otaName')`,
        reservations: sql<number>`(count(*) filter (where ${sold}))::int`,
        nights: sql<number>`coalesce(sum(${reservations.checkOut} - ${reservations.checkIn}) filter (where ${sold}), 0)::int`,
        revenue: sql<number>`coalesce(sum(${reservations.totalAmount}) filter (where ${sold}), 0)::float8`,
        commission: sql<number>`coalesce(sum(${commissionShare}) filter (where ${sold}), 0)::float8`,
        cancelled: sql<number>`(count(*) filter (where ${eq(reservations.status, 'cancelled')}))::int`,
        noShows: sql<number>`(count(*) filter (where ${eq(reservations.status, 'no_show')}))::int`,
      })
      .from(reservations)
      .leftJoin(channelBookings, eq(channelBookings.id, reservations.channelBookingId))
      .where(
        and(
          eq(reservations.propertyId, property.id),
          gte(reservations.checkIn, input.from),
          lt(reservations.checkIn, end),
          bookedBy(input.booker, reservations.companyId),
        ),
      )
      .groupBy(reservations.channel, channelBookings.ota);

    return {
      currency: property.currency,
      channels: rows
        .map((row) => ({
          ...row,
          adr: perNight(row.revenue, row.nights),
          netAdr: perNight(row.revenue - row.commission, row.nights),
        }))
        .toSorted((a, b) => b.revenue - a.revenue || b.reservations - a.reservations),
    };
  });
