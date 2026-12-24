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

/** A locked stay's room charge for one night, none when its price does not cover the night. */
const nightOf = async (tx: Tx, reservationId: string, day: string) => {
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

  const charges =
    day < reservation.checkIn || day >= reservation.checkOut
      ? []
      : roomCharges({
          reservationId: reservation.id,
          price: reservation.price,
          from: day,
          productId: type?.productId ?? null,
          withDiscount: false,
        }).filter((charge) => charge.serviceDate === day);

  return { reservation, charges };
};

/** Posts a stay's charges for the night unless the night is already charged. */
const postCharges = async (
  tx: Tx,
  member: PluginMember,
  { reservation, charges }: Awaited<ReturnType<typeof nightOf>>,
  day: string,
) => {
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
 * Posts a guest's room charge for one night of their stay that has none, at the night's rate, as
 * check-in would have: the same line, so it can never be posted twice. A night already charged is
 * left as it is and nothing is posted.
 */
export const postNight = async (
  tx: Tx,
  member: PluginMember,
  { reservationId, day }: { reservationId: string; day: string },
) => {
  const night = await nightOf(tx, reservationId, day);

  if (!night.charges.length) {
    throw fail('NO_RATE', `${night.reservation.number} has no rate for the night of ${day}`, {
      date: day,
    });
  }

  return postCharges(tx, member, night, day);
};

/**
 * Posts the room charge of every night a property's guests stayed on a day with none, one stay at a
 * time as `postNight` does. A stay whose price does not cover the night is skipped, for the desk to
 * charge by hand. Returns how many nights it posted and the stays it skipped.
 */
export const postNights = async (
  tx: Tx,
  member: PluginMember,
  { propertyId, day }: { propertyId: string; day: string },
) => {
  await assertDayOpen(tx, propertyId, day);
  let posted = 0;
  const skipped: { reservationId: string; number: string }[] = [];

  // One stay at a time: each locks its reservation and its folio's balance.
  await inOrder(await unpostedNights(tx, propertyId, day), async (reservationId) => {
    const night = await nightOf(tx, reservationId, day);

    if (!night.charges.length) {
      skipped.push({ reservationId, number: night.reservation.number });

      return;
    }

    if ((await postCharges(tx, member, night, day)).length > 0) posted += 1;
  });

  return { posted, skipped };
};
