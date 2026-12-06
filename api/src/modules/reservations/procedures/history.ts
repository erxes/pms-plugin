import { ORPCError } from '@orpc/server';
import { passCoreError } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { timelineOf } from '#/db/outbox.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { found } from '#/lib/errors.ts';
import { Id } from '#/lib/validation.ts';
import { callsCore } from '#/orpc.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';

const HistoryEntry = z.object({
  /** The old system's id for the line, so a rerun adds it once. */
  key: Id,
  type: z.enum(['created', 'updated', 'confirmed', 'cancelled']),
  summary: z.string().trim().min(1).max(500),
  occurredAt: z.coerce.date(),
  /** The member who did it, shown as the line's author. */
  actorUserId: Id.optional(),
});

// Straight onto the reservation's timeline: core publishes no event, so no automation,
// webhook or notification sees a booking's past again.
const importHistory = callsCore(PERMISSIONS.reservationImport)
  .use(ofRecord('reservation'))
  .route({
    summary:
      "Add a reservation's history from an old system to its timeline, keeping each line's time; a rerun adds nothing twice",
  })
  .input(Within.extend({ id: Id, entries: z.array(HistoryEntry).max(200) }))
  .output(z.object({ added: z.number().int(), skipped: z.number().int() }))
  .handler(async ({ input, context: { member } }) => {
    const [reservation] = await withOrg(member.orgId, (tx) =>
      tx.select({ id: reservations.id }).from(reservations).where(eq(reservations.id, input.id)),
    );

    const { id } = found(reservation, 'reservation');
    const target = timelineOf('reservation');
    const client = core.forOrg(member.orgId);

    const results = await Promise.all(
      input.entries.map((entry) =>
        client.activities.create({
          targetType: target,
          targetId: id,
          type: `pms.reservation.${entry.type}`,
          summary: entry.summary,
          data: { imported: true },
          occurredAt: entry.occurredAt.toISOString(),
          actorUserId: entry.actorUserId,
          dedupeKey: `history:${id}:${entry.key}`,
          entityType: target,
          entityId: id,
        }),
      ),
    );

    const added = results.filter(({ created }) => created).length;

    return { added, skipped: input.entries.length - added };
  });

// Takes imported lines back off a timeline, by the keys they were imported with. The
// reservation may be gone already; a line that is not there is skipped.
const removeHistory = callsCore(PERMISSIONS.reservationImport)
  .use(ofRecord('reservation'))
  .route({
    summary: "Remove lines imported with reservation.importHistory from a reservation's timeline",
  })
  .input(Within.extend({ id: Id, keys: z.array(Id).max(200) }))
  .output(z.object({ removed: z.number().int() }))
  .handler(async ({ input, context: { member } }) => {
    const client = core.forOrg(member.orgId);

    const results = await Promise.all(
      input.keys.map((key) =>
        client.activities
          .remove({ id: `key:history:${input.id}:${key}` })
          .then(() => true)
          .catch((error: unknown) => {
            if (error instanceof ORPCError && error.code === 'NOT_FOUND') return false;

            return passCoreError('activities')(error);
          }),
      ),
    );

    return { removed: results.filter(Boolean).length };
  });

export const historyProcedures = { importHistory, removeHistory };
