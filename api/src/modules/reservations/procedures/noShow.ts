import type { PluginMember } from '@erxes/plugin-sdk';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { fail } from '#/lib/errors.ts';
import { inOrder } from '#/lib/sequence.ts';
import { Id } from '#/lib/validation.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { assertWithinLimit } from '#/modules/approvals/services/gate.ts';
import { loadProperty, type Rules, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { needs, writes } from '#/orpc.ts';
import {
  assertBefore,
  lockReservation,
  Reservation,
  type ReservationRow,
} from '../models/model.ts';
import { markNoShow, noShowFee } from './lifecycle.ts';

/**
 * Marks a locked reservation a no-show: it must be confirmed and its arrival day come. Its fee
 * follows the property's rule; waiving one needs the price override and stays within the limit.
 */
const markArrived = async (
  tx: Tx,
  member: PluginMember,
  reservation: ReservationRow,
  { rules, waiveFee }: { rules: Rules; waiveFee: boolean },
) => {
  assertBefore(reservation, ['confirmed']);

  if (rules.today < reservation.checkIn) {
    throw fail(
      'NOT_ARRIVED',
      `${reservation.number} arrives on ${reservation.checkIn}: cancel it instead`,
      { checkIn: reservation.checkIn },
    );
  }

  const due = await noShowFee(tx, reservation, rules.noShowCharge);

  if (waiveFee && due > 0) {
    needs(member, PERMISSIONS.priceOverride, 'waive the no-show fee');
    await assertWithinLimit(tx, reservation.propertyId, due);
  }

  return markNoShow(tx, member, reservation, { fee: waiveFee ? 0 : due, today: rules.today });
};

const noShow = writes(PERMISSIONS.reservationCancel)
  .use(ofRecord('reservation'))
  .route({
    summary:
      'Mark a confirmed reservation a no-show from its arrival day and post the no-show fee unless waived',
  })
  .input(Within.extend({ id: Id, waiveFee: z.boolean().default(false) }))
  .output(Reservation)
  .handler(async ({ input, context: { tx, member } }) => {
    const reservation = await lockReservation(tx, input.id);
    const rules = await rulesFor(tx, await loadProperty(tx, reservation.propertyId));

    return markArrived(tx, member, reservation, { rules, waiveFee: input.waiveFee });
  });

/**
 * Marks many of a property's confirmed reservations no-shows at once, as one change: one that is
 * not the property's, not confirmed or not yet due refuses the whole batch, naming it.
 */
const noShowMany = writes(PERMISSIONS.reservationCancel)
  .use(inProperty())
  .route({
    summary:
      "Mark many of a property's confirmed reservations no-shows at once, each with its no-show fee unless waived; all or none",
  })
  .input(
    z.object({
      propertyId: Id,
      ids: z.array(Id).min(1).max(100),
      waiveFee: z.boolean().default(false),
    }),
  )
  .output(z.array(Reservation))
  .handler(async ({ input, context: { tx, member } }) => {
    const rules = await rulesFor(tx, await loadProperty(tx, input.propertyId));
    const ended: z.infer<typeof Reservation>[] = [];

    // One order for the locks, so two batches that share a reservation never wait on each other.
    await inOrder([...new Set(input.ids)].toSorted(), async (id) => {
      const reservation = await lockReservation(tx, id, input.propertyId);

      ended.push(await markArrived(tx, member, reservation, { rules, waiveFee: input.waiveFee }));
    });

    return ended;
  });

export const noShowProcedures = { noShow, noShowMany };
