import { and, desc, eq, getTableColumns } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { ENTITY_TYPES } from '#/db/outbox.ts';
import { history } from '#/db/schema/property.ts';
import { reads } from '#/orpc.ts';
import { Id } from '../shared.ts';

const { orgId, ...columns } = getTableColumns(history);

const Entry = createSelectSchema(history).omit({ orgId: true });

const list = reads(PERMISSIONS.view)
  .input(z.object({ entityType: z.enum(ENTITY_TYPES), entityId: Id }))
  .output(z.object({ items: z.array(Entry) }))
  .handler(async ({ input, context: { tx } }) => ({
    items: await tx
      .select(columns)
      .from(history)
      .where(and(eq(history.entityType, input.entityType), eq(history.entityId, input.entityId)))
      .orderBy(desc(history.createdAt), desc(history.id))
      .limit(200),
  }));

export const historyProcedures = { list };
