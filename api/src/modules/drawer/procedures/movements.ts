import { and, desc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { drawerMovements } from '#/db/schema/drawer.ts';
import { fail } from '#/lib/errors.ts';
import { Page, pageOf, pageOutput } from '#/lib/pagination.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { readsCore } from '#/orpc.ts';
import { DrawerMovement, movementColumns, ShiftRef } from '../models/model.ts';
import { currentShift } from '../services/ledger.ts';
import { DrawerMember, drawerMembers } from '../services/members.ts';

export const movements = readsCore([
  PERMISSIONS.drawerWork,
  PERMISSIONS.drawerSupervise,
  PERMISSIONS.reportView,
])
  .use(inProperty())
  .route({
    summary:
      'Read cash movements for a reception shift, newest first. Historical shifts require report access.',
  })
  .input(ShiftRef.extend(Page.shape))
  .output(pageOutput(DrawerMovement).extend({ members: z.array(DrawerMember) }))
  .handler(async ({ input, context: { member } }) => {
    const result = await withOrg(member.orgId, async (tx) => {
      if (!member.can(PERMISSIONS.reportView)) {
        const active = await currentShift(tx, input.propertyId);

        if (active?.id !== input.shiftId && active?.previousShiftId !== input.shiftId) {
          throw fail('NOT_ALLOWED', 'Viewing older reception shifts requires report access', {
            permission: PERMISSIONS.reportView,
          });
        }
      }

      const { id, createdAt, propertyId, shiftId } = drawerMovements;

      const after = input.cursor
        ? sql`(${createdAt}, ${id}) < (select m.created_at, m.id from pms_drawer_movements m where m.id = ${input.cursor} and m.property_id = ${input.propertyId} and m.shift_id = ${input.shiftId})`
        : undefined;

      const rows = await tx
        .select(movementColumns)
        .from(drawerMovements)
        .where(and(eq(propertyId, input.propertyId), eq(shiftId, input.shiftId), after))
        .orderBy(desc(createdAt), desc(id))
        .limit(input.limit + 1);

      return pageOf(rows, input.limit);
    });

    return {
      ...result,
      members: await drawerMembers(
        member.orgId,
        result.items.map((m) => m.actorId),
      ),
    };
  });
