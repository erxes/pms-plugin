import { and, asc, eq, inArray, lt, sql, sum } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { drawerMovements, drawerShifts } from '#/db/schema/drawer.ts';
import { addDays } from '#/lib/dates.ts';
import { Day, Id } from '#/lib/validation.ts';
import { inProperty } from '#/modules/access/scope.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { readsCore } from '#/orpc.ts';
import { DrawerMember, drawerMembers, shiftSigners } from '../services/members.ts';
import { DrawerMovement, DrawerRow, movementColumns, shiftColumns } from '../models/model.ts';
import { lockDrawer } from '../services/ledger.ts';

const MovementTotal = DrawerMovement.pick({ phase: true, kind: true, amount: true });

const ShiftDetail = DrawerRow.extend({
  totals: z.array(MovementTotal),
  corrections: z.array(DrawerMovement),
});

/** The drawer totals at the time staff counted, and corrections they recorded afterwards. */
const cashOf = async (tx: Tx, shifts: z.infer<typeof DrawerRow>[]) => {
  if (!shifts.length) return [];

  const selected = inArray(
    drawerMovements.shiftId,
    shifts.map((shift) => shift.id),
  );

  const { shiftId, phase, kind, amount, afterCount } = drawerMovements;

  const totals = await tx
    .select({ shiftId, phase, kind, amount: sum(amount).mapWith(Number) })
    .from(drawerMovements)
    .where(and(selected, eq(afterCount, false)))
    .groupBy(shiftId, phase, kind)
    .orderBy(phase, kind);

  const corrections = await tx
    .select(movementColumns)
    .from(drawerMovements)
    .where(and(selected, eq(afterCount, true)))
    .orderBy(asc(drawerMovements.createdAt));

  const totalsByShift = Map.groupBy(totals, (row) => row.shiftId);
  const correctionsByShift = Map.groupBy(corrections, (move) => move.shiftId);

  return shifts.map((shift) => ({
    ...shift,
    totals: totalsByShift.get(shift.id) ?? [],
    corrections: correctionsByShift.get(shift.id) ?? [],
  }));
};

const dayOf = async (tx: Tx, orgId: string, input: { propertyId: string; day: string }) => {
  const { id, timezone } = await loadProperty(tx, input.propertyId);
  const atMidnight = (date: string) => sql`(${date}::timestamp at time zone ${timezone})`;
  await lockDrawer(tx, orgId, id);

  const [first] = await tx
    .select({ openedAt: drawerShifts.openedAt })
    .from(drawerShifts)
    .where(eq(drawerShifts.propertyId, id))
    .orderBy(asc(drawerShifts.openedAt))
    .limit(1);

  const shifts = await tx
    .select(shiftColumns)
    .from(drawerShifts)
    .where(
      and(
        eq(drawerShifts.propertyId, id),
        lt(drawerShifts.openedAt, atMidnight(addDays(input.day, 1))),
        sql`coalesce(${drawerShifts.acceptedAt}, clock_timestamp()) > ${atMidnight(input.day)}`,
      ),
    )
    .orderBy(asc(drawerShifts.openedAt));

  return { trackingStartedAt: first?.openedAt ?? null, shifts: await cashOf(tx, shifts) };
};

export const day = readsCore(PERMISSIONS.reportView)
  .use(inProperty())
  .route({
    summary:
      'List reception shifts and handovers overlapping a local calendar day, with their full counts and later corrections',
  })
  .input(z.object({ propertyId: Id, day: Day }))
  .output(
    z.object({
      trackingStartedAt: z.date().nullable(),
      shifts: z.array(ShiftDetail),
      members: z.array(DrawerMember),
    }),
  )
  .handler(async ({ input, context: { member } }) => {
    const result = await withOrg(member.orgId, (tx) => dayOf(tx, member.orgId, input));

    const members = await drawerMembers(
      member.orgId,
      result.shifts.flatMap((shift) => [
        ...shiftSigners(shift),
        ...shift.corrections.map((m) => m.actorId),
      ]),
    );

    return { ...result, members };
  });
