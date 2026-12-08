import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { shiftPeriods } from '#/db/schema/shifts.ts';
import { Id, Name, TimeOfDay } from '#/lib/validation.ts';
import { reads, writes } from '#/orpc.ts';
import { inProperty } from '#/modules/access/scope.ts';

const Period = z
  .object({ name: Name, startsAt: TimeOfDay, endsAt: TimeOfDay })
  .refine((period) => period.startsAt !== period.endsAt, {
    message: 'A shift ends at another time than it starts',
    path: ['endsAt'],
  });

const periodColumns = {
  id: shiftPeriods.id,
  name: shiftPeriods.name,
  startsAt: shiftPeriods.startsAt,
  endsAt: shiftPeriods.endsAt,
};

const PeriodRow = z.object({
  id: z.string(),
  name: z.string(),
  startsAt: z.string(),
  endsAt: z.string(),
});

const listPeriods = reads(PERMISSIONS.shiftWork)
  .use(inProperty())
  .route({ summary: 'List a property’s shift times, in their order' })
  .input(z.object({ propertyId: Id }))
  .output(z.object({ items: z.array(PeriodRow) }))
  .handler(async ({ input, context: { tx } }) => ({
    items: await tx
      .select(periodColumns)
      .from(shiftPeriods)
      .where(eq(shiftPeriods.propertyId, input.propertyId))
      .orderBy(asc(shiftPeriods.sort)),
  }));

const savePeriods = writes(PERMISSIONS.shiftManage)
  .use(inProperty())
  .route({
    summary:
      'Set a property’s shift times, replacing the list. Times are the property’s local time.',
  })
  .input(z.object({ propertyId: Id, periods: z.array(Period).max(12) }))
  .output(z.object({ items: z.array(PeriodRow) }))
  .handler(async ({ input, context: { tx, member } }) => {
    await tx.delete(shiftPeriods).where(eq(shiftPeriods.propertyId, input.propertyId));

    const items =
      input.periods.length === 0
        ? []
        : await tx
            .insert(shiftPeriods)
            .values(
              input.periods.map((period, sort) => ({
                ...period,
                sort,
                orgId: member.orgId,
                propertyId: input.propertyId,
              })),
            )
            .returning(periodColumns);

    return { items };
  });

export const periodProcedures = { list: listPeriods, save: savePeriods };
