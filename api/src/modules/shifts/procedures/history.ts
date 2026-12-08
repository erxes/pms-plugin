import { and, asc, desc, eq, getTableColumns, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { folioPayments } from '#/db/schema/folios.ts';
import { properties } from '#/db/schema/property.ts';
import { drawerMovements, drawerShifts } from '#/db/schema/shifts.ts';
import { found } from '#/lib/errors.ts';
import { Day, Id } from '#/lib/validation.ts';
import { needs, reads } from '#/orpc.ts';
import { inProperty, ofRecord } from '#/modules/access/scope.ts';
import { Movement, Shift } from '../models/model.ts';
import { describeShift, describeShifts } from '../services/shifts.ts';

const listShifts = reads(PERMISSIONS.shiftWork)
  .use(inProperty())
  .route({
    summary:
      'List the shifts opened between two local dates, newest first. Without shift supervision, only your own.',
  })
  .input(
    z.object({
      propertyId: Id,
      from: Day,
      to: Day,
      drawerId: Id.optional(),
      holderId: Id.optional(),
    }),
  )
  .output(z.object({ items: z.array(Shift) }))
  .handler(async ({ input, context: { tx, member } }) => {
    const holderId = member.can(PERMISSIONS.shiftManage) ? input.holderId : member.userId;
    const openedOn = sql`(${drawerShifts.openedAt} at time zone ${properties.timezone})::date`;

    const rows = await tx
      .select({ shift: drawerShifts })
      .from(drawerShifts)
      .innerJoin(properties, eq(properties.id, drawerShifts.propertyId))
      .where(
        and(
          eq(drawerShifts.propertyId, input.propertyId),
          sql`${openedOn} between ${input.from} and ${input.to}`,
          input.drawerId === undefined ? undefined : eq(drawerShifts.drawerId, input.drawerId),
          holderId === undefined ? undefined : eq(drawerShifts.holderId, holderId),
        ),
      )
      .orderBy(desc(drawerShifts.openedAt));

    return {
      items: await describeShifts(
        tx,
        rows.map((row) => row.shift),
      ),
    };
  });

const getShift = reads(PERMISSIONS.shiftWork)
  .use(ofRecord('shift'))
  .route({ summary: 'A shift with each payment, refund and cash movement on it' })
  .input(z.object({ id: Id }))
  .output(Shift.extend({ movements: z.array(Movement) }))
  .handler(async ({ input, context: { tx, member } }) => {
    const [shift] = await tx.select().from(drawerShifts).where(eq(drawerShifts.id, input.id));
    const row = found(shift, 'shift');

    if (row.holderId !== member.userId) {
      needs(member, PERMISSIONS.shiftManage, 'see another member’s shift');
    }

    const movements = await tx
      .select({ ...getTableColumns(drawerMovements), folioId: folioPayments.folioId })
      .from(drawerMovements)
      .leftJoin(folioPayments, eq(folioPayments.id, drawerMovements.paymentId))
      .where(eq(drawerMovements.shiftId, row.id))
      .orderBy(asc(drawerMovements.createdAt));

    return { ...(await describeShift(tx, row)), movements };
  });

export const shiftHistoryProcedures = { list: listShifts, get: getShift };
