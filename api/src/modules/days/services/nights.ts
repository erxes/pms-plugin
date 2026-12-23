import type { PluginMember } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { roomTypes } from '#/db/schema/property.ts';
import { fail } from '#/lib/errors.ts';
import { inOrder } from '#/lib/sequence.ts';
import { postItems, roomCharges } from '#/modules/folios/models/model.ts';
import { balanceChanged } from '#/modules/folios/services/balances.ts';
import { roomFolioOf } from '#/modules/folios/services/groups.ts';
import { lockReservation } from '#/modules/reservations/models/model.ts';
import { nightCharged } from '../queries/nights.ts';
import { unpostedNights } from './audit.ts';
import { assertDayOpen } from './close.ts';
import { folioReason } from '#/manifest/summaries.ts';

/**
 * Posts a guest's room charge for one night of their stay that has none, at the night's rate, as
 * check-in would have: the same line, so it can never be posted twice. A night already charged is
 * left as it is and nothing is posted.
 */
export const postNight = async (
  tx: Tx,
  member: PluginMember,
  { reservationId, day }: { reservationId: string; day: string },
) => {
  const reservation = await lockReservation(tx, reservationId);

  if (reservation.status !== 'checked_in' && reservation.status !== 'checked_out') {
    throw fail('WRONG_STATUS', `${reservation.number} has not checked in`, {
      status: reservation.status,
    });
  }

  const [type] = await tx
    .select({ productId: roomTypes.productId })
    .from(roomTypes)
    .where(eq(roomTypes.id, reservation.roomTypeId));

  const charges = roomCharges({
    reservationId: reservation.id,
    price: reservation.price,
    from: day,
    productId: type?.productId ?? null,
    withDiscount: false,
  }).filter((charge) => charge.serviceDate === day);

  if (!charges.length || day < reservation.checkIn || day >= reservation.checkOut) {
    throw fail('NO_RATE', `${reservation.number} has no rate for the night of ${day}`, {
      date: day,
    });
  }

  await assertDayOpen(tx, reservation.propertyId, day);
  const folio = await roomFolioOf(tx, reservation);

  if (
    await nightCharged(tx, {
      propertyId: reservation.propertyId,
      reservationId: reservation.id,
      day,
    })
  ) {
    return [];
  }

  const items = await postItems(tx, member, folio, charges);

  await balanceChanged(tx, folio, {
    orgId: member.orgId,
    reason: folioReason('Room night of {{date}} posted', { date: day }),
    actorUserId: member.userId,
  });

  return items;
};

/**
 * Posts the room charge of every night a property's guests stayed on a day with none, one stay at a
 * time as `postNight` does. Returns how many nights it posted.
 */
export const postNights = async (
  tx: Tx,
  member: PluginMember,
  { propertyId, day }: { propertyId: string; day: string },
) => {
  await assertDayOpen(tx, propertyId, day);
  let posted = 0;

  // One stay at a time: each locks its reservation and its folio's balance.
  await inOrder(await unpostedNights(tx, propertyId, day), async (reservationId) => {
    const lines = await postNight(tx, member, { reservationId, day });

    if (lines.length > 0) posted += 1;
  });

  return posted;
};
