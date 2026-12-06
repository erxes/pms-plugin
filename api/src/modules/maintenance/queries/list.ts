import { and, desc, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { maintenanceOrders, ORDER_STATUSES } from '#/db/schema/operations.ts';
import { properties, rooms } from '#/db/schema/property.ts';
import { found } from '#/lib/errors.ts';
import { reads } from '#/orpc.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { type FilterFields, Narrow, narrowed } from '#/modules/listFilter.ts';
import { Id } from '#/lib/validation.ts';
import { firstPageTotal, Page, pageOf, pageOutput } from '#/lib/pagination.ts';
import { Order, orderColumns } from '../models/model.ts';

const Listed = Order.extend({ roomNumber: z.string().nullable(), propertyName: z.string() });

const FILTER: FilterFields = {
  'subject.number': { expr: maintenanceOrders.number, type: 'text' },
  'subject.description': { expr: maintenanceOrders.description, type: 'text' },
  'subject.roomNumber': { expr: rooms.number, type: 'text' },
  'subject.category': { expr: maintenanceOrders.category, type: 'select' },
  'subject.status': { expr: maintenanceOrders.status, type: 'select' },
  'subject.priority': { expr: maintenanceOrders.priority, type: 'select' },
  'subject.assigneeId': { expr: maintenanceOrders.assigneeId, type: 'member' },
  'subject.outOfOrder': { expr: maintenanceOrders.outOfOrder, type: 'boolean' },
  'subject.plannedStart': { expr: maintenanceOrders.plannedStart, type: 'date' },
  'subject.createdAt': { expr: maintenanceOrders.createdAt, type: 'date' },
};

const selectListed = (tx: Tx) =>
  tx
    .select({ ...orderColumns, roomNumber: rooms.number, propertyName: properties.name })
    .from(maintenanceOrders)
    .innerJoin(properties, eq(properties.id, maintenanceOrders.propertyId))
    .leftJoin(rooms, eq(rooms.id, maintenanceOrders.roomId));

export const get = reads(PERMISSIONS.maintenanceView)
  .use(ofRecord('maintenanceOrder'))
  .route({ summary: 'Get one maintenance order by id, with its room number and property name' })
  .input(Within.extend({ id: Id }))
  .output(Listed)
  .handler(async ({ input, context: { tx } }) =>
    found(
      (await selectListed(tx).where(eq(maintenanceOrders.id, input.id)))[0],
      'maintenance_order',
    ),
  );

export const list = reads(PERMISSIONS.maintenanceView)
  .use(inProperty())
  .route({
    summary:
      'List a property’s maintenance orders, newest first; filter by room, statuses, assignee or search',
  })
  .input(
    Page.extend(Narrow.shape).extend({
      propertyId: Id,
      statuses: z.array(z.enum(ORDER_STATUSES)).max(5).optional(),
      roomId: Id.optional(),
      assigneeId: Id.optional(),
    }),
  )
  .output(pageOutput(Listed))
  .handler(async ({ input, context: { tx, member } }) => {
    const query = selectListed(tx).where(
      and(
        eq(maintenanceOrders.propertyId, input.propertyId),
        narrowed(input, {
          fields: FILTER,
          search: [maintenanceOrders.number, maintenanceOrders.description, rooms.number],
          userId: member.userId,
        }),
        input.statuses?.length ? inArray(maintenanceOrders.status, input.statuses) : undefined,
        input.roomId ? eq(maintenanceOrders.roomId, input.roomId) : undefined,
        input.assigneeId ? eq(maintenanceOrders.assigneeId, input.assigneeId) : undefined,
        input.cursor
          ? sql`(${maintenanceOrders.createdAt}, ${maintenanceOrders.id}) < (select o.created_at, o.id from pms_maintenance_orders o where o.id = ${input.cursor})`
          : undefined,
      ),
    );

    const total = await firstPageTotal(tx, input.cursor, query);

    const rows = await query
      .orderBy(desc(maintenanceOrders.createdAt), desc(maintenanceOrders.id))
      .limit(input.limit + 1);

    return { ...pageOf(rows, input.limit), ...total };
  });
