import { eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { properties } from '#/db/schema/property.ts';
import { services } from '#/db/schema/services.ts';
import { found } from '#/errors.ts';

const { orgId, syncedAt, ...columns } = getTableColumns(services);

export const DurationMinutes = z.int32().positive().nullable().optional();

/** A menu line with its property: its name, and its currency, which the price is in. */
export const Service = createSelectSchema(services)
  .omit({ orgId: true, syncedAt: true })
  .extend({ currency: z.string(), propertyName: z.string(), timezone: z.string() });

export const selectServices = (tx: Tx) =>
  tx
    .select({
      ...columns,
      currency: properties.currency,
      propertyName: properties.name,
      timezone: properties.timezone,
    })
    .from(services)
    .innerJoin(properties, eq(properties.id, services.propertyId));

export const loadService = async (tx: Tx, id: string) =>
  found((await selectServices(tx).where(eq(services.id, id)))[0], 'service');
