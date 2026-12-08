import { and, asc, eq, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { uniqueViolation } from '#/db/client.ts';
import { cashDrawers, drawerShifts } from '#/db/schema/shifts.ts';
import { fail, found } from '#/lib/errors.ts';
import { changesSomething, Id, Name, NOTHING_TO_CHANGE } from '#/lib/validation.ts';
import { reads, writes } from '#/orpc.ts';
import { inProperty, ofRecord } from '#/modules/access/scope.ts';
import { leftInDrawers } from '#/modules/shifts/services/shifts.ts';
import { ForeignAmount } from '../models/model.ts';

const Drawer = z.object({ id: z.string(), name: z.string(), active: z.boolean() });

const drawerColumns = { id: cashDrawers.id, name: cashDrawers.name, active: cashDrawers.active };

const nameTaken = (error: unknown): never => {
  if (uniqueViolation(error) === 'pms_cash_drawers_org_property_name_key') {
    throw fail('TAKEN', 'A drawer by that name already exists here', { field: 'name' });
  }

  throw error;
};

const listDrawers = reads(PERMISSIONS.shiftWork)
  .use(inProperty())
  .route({
    summary:
      'List a property’s cash drawers, by name, with the shift open on each and the cash in minor units the last shift left in it',
  })
  .input(z.object({ propertyId: Id }))
  .output(
    z.object({
      items: z.array(
        Drawer.extend({
          expected: z.int(),
          expectedForeign: z.array(ForeignAmount),
          openShift: z
            .object({ id: z.string(), holderId: z.string(), openedAt: z.date() })
            .nullable(),
        }),
      ),
    }),
  )
  .handler(async ({ input, context: { tx } }) => {
    const rows = await tx
      .select({
        ...drawerColumns,
        shiftId: drawerShifts.id,
        holderId: drawerShifts.holderId,
        openedAt: drawerShifts.openedAt,
      })
      .from(cashDrawers)
      .leftJoin(
        drawerShifts,
        and(eq(drawerShifts.drawerId, cashDrawers.id), isNull(drawerShifts.closedAt)),
      )
      .where(eq(cashDrawers.propertyId, input.propertyId))
      .orderBy(asc(cashDrawers.name));

    const leftIn = await leftInDrawers(
      tx,
      rows.map((row) => row.id),
    );

    return {
      items: rows.map(({ shiftId, holderId, openedAt, ...drawer }) => ({
        ...drawer,
        expected: leftIn(drawer.id).cash,
        expectedForeign: leftIn(drawer.id).foreign,
        openShift:
          shiftId === null || holderId === null || openedAt === null
            ? null
            : { id: shiftId, holderId, openedAt },
      })),
    };
  });

const addDrawer = writes(PERMISSIONS.shiftManage)
  .use(inProperty())
  .route({ summary: 'Add a cash drawer to a property' })
  .input(z.object({ propertyId: Id, name: Name }))
  .output(Drawer)
  .handler(async ({ input, context: { tx, member } }) => {
    const [row] = await tx
      .insert(cashDrawers)
      .values({
        orgId: member.orgId,
        propertyId: input.propertyId,
        name: input.name,
        createdBy: member.userId,
      })
      .returning(drawerColumns)
      .catch(nameTaken);

    return found(row, 'cash_drawer');
  });

const editDrawer = writes(PERMISSIONS.shiftManage)
  .use(ofRecord('drawer'))
  .route({ summary: 'Rename a cash drawer, or turn it off or on' })
  .input(
    z
      .object({ id: Id, name: Name.optional(), active: z.boolean().optional() })
      .refine(changesSomething('id'), NOTHING_TO_CHANGE),
  )
  .output(Drawer)
  .handler(async ({ input: { id, ...changes }, context: { tx } }) => {
    if (changes.active === false) {
      const [open] = await tx
        .select({ id: drawerShifts.id })
        .from(drawerShifts)
        .where(and(eq(drawerShifts.drawerId, id), isNull(drawerShifts.closedAt)));

      if (open) throw fail('DRAWER_IN_USE', 'Close the shift open on this drawer first');
    }

    const [row] = await tx
      .update(cashDrawers)
      .set(changes)
      .where(eq(cashDrawers.id, id))
      .returning(drawerColumns)
      .catch(nameTaken);

    return found(row, 'cash_drawer');
  });

export const drawerProcedures = { list: listDrawers, add: addDrawer, edit: editDrawer };
