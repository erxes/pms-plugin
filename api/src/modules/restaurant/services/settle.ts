import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { checkLines, checks } from '#/db/schema/checks.ts';
import {
  folioOfReservation,
  type FolioRow,
  openFolio,
  postItems,
} from '#/modules/folios/models/model.ts';
import { balanceChanged, closeIfSettled } from '#/modules/folios/services/balances.ts';
import { routed } from '#/modules/folios/services/routing.ts';
import { loadProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { lockReservation } from '#/modules/reservations/models/model.ts';
import { fail } from '#/lib/errors.ts';
import { loadCheck, lockOpenCheck } from '../models/model.ts';
import { refreshCheckPrices } from './checkPrices.ts';
import { assertWithinLimit } from '#/modules/approvals/services/gate.ts';
import { confirmDue } from '#/modules/pricing/confirm.ts';
import { chargesOf, dueOf, type CheckChargeLine } from './pricing.ts';
import { touchDoc } from '#/modules/stock/documents.ts';
import { checkDoc } from './stock.ts';

/**
 * Posts each line of the check to the folio, at the property's tax, once: a line is the charge's
 * source. Its discount follows them. Then the check is closed on that folio.
 */
export const closeOn = async (
  tx: Tx,
  member: PluginMember,
  checkId: string,
  folio: FolioRow,
  { lines, expectedDue }: { lines: CheckChargeLine[]; expectedDue?: number },
) => {
  const check = await loadCheck(tx, checkId);

  if (!lines.length) {
    throw fail('EMPTY_CHECK', `Check ${check.number} has nothing on it: void it instead`);
  }

  const property = await loadProperty(tx, check.propertyId);

  if (folio.currency !== property.currency) {
    throw fail(
      'CURRENCY_MISMATCH',
      `Check ${check.number} is in ${property.currency}, the folio in ${folio.currency}`,
      { currency: folio.currency },
    );
  }

  const charges = chargesOf(await rulesFor(tx, property), check, lines);
  const reduction = -(charges.find((line) => line.kind === 'discount')?.amount ?? 0);

  if (reduction > check.approvedReduction) await assertWithinLimit(tx, check.propertyId, reduction);
  confirmDue(dueOf(charges).due, expectedDue);
  await postItems(tx, member, folio, charges);

  await balanceChanged(tx, folio, {
    orgId: member.orgId,
    reason: `Check ${check.number} charged`,
    actorUserId: member.userId,
  });

  // What was not sent to the kitchen was served from the bar or the counter.
  await tx
    .update(checkLines)
    .set({ status: 'served' })
    .where(and(eq(checkLines.checkId, check.id), eq(checkLines.status, 'new')));

  await tx
    .update(checks)
    .set({
      status: 'closed',
      reservationId: folio.reservationId,
      folioId: folio.id,
      closedAt: new Date(),
      closedBy: member.userId,
    })
    .where(eq(checks.id, check.id));

  // Its goods left the outlet as they stood: sent again for a check opened before PMS kept stock.
  await touchDoc(tx, checkDoc(check.id));
};

/** Charges a check to a guest in the house, on their stay's folio at the same property. */
export const chargeCheckToRoom = async (
  tx: Tx,
  member: PluginMember,
  input: { id: string; reservationId: string; expectedDue?: number },
) => {
  const check = await lockOpenCheck(tx, input.id);
  // A reservation at another property is not found, so its number and status stay hidden.
  const reservation = await lockReservation(tx, input.reservationId, check.propertyId);

  if (reservation.status !== 'checked_in') {
    throw fail('NOT_IN_HOUSE', `Reservation ${reservation.number} is not checked in`);
  }

  const lines = await refreshCheckPrices(tx, check);
  const folio = await routed(tx, await folioOfReservation(tx, reservation.id), 'restaurant');

  await closeOn(tx, member, check.id, folio, {
    lines,
    expectedDue: input.expectedDue,
  });
};

/**
 * Bills a check on a walk-in folio of its own, which takes the payment as any folio does and
 * closes itself once paid.
 */
export const billCheck = async (tx: Tx, member: PluginMember, id: string, expectedDue?: number) => {
  const check = await lockOpenCheck(tx, id);
  const property = await loadProperty(tx, check.propertyId);

  const folio = await openFolio(
    tx,
    member,
    { propertyId: property.id, currency: property.currency },
    null,
  );

  const lines = await refreshCheckPrices(tx, check);
  await closeOn(tx, member, check.id, folio, { lines, expectedDue });
  // Nothing due (a check comped whole) leaves nothing to pay, so the folio closes now.
  await closeIfSettled(tx, folio, member.userId);

  return folio.id;
};
