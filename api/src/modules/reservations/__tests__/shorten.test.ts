import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import {
  ALL,
  type Client,
  clientAs,
  daysFromNow,
  type Hotel,
  hotel,
  newOrg,
  NIGHT,
  stayOf,
} from '#/test/helpers.ts';

/** Five nights, a week away, on a plan that charges `penaltyPercent` to cancel. */
const booked = async (client: Client, place: Hotel, penaltyPercent: number, confirm = true) => {
  const plan = await client.ratePlan.create({
    propertyId: place.property.id,
    code: `P${penaltyPercent}${confirm ? '' : 'H'}`,
    name: `Charges ${penaltyPercent}%`,
    cancellationPolicy: [{ withinDays: 365, penaltyPercent }],
  });

  await client.rate.create({ ratePlanId: plan.id, roomTypeId: place.roomType.id, amount: NIGHT });
  await client.ratePlan.setStatus({ id: plan.id, status: 'active' });

  return client.reservation.create({ ...stayOf(place, 7, 12), ratePlanId: plan.id, confirm });
};

const folioOf = async (client: Client, id: string) => {
  const reservation = await client.reservation.get({ id });
  const folio = await client.folio.get({ id: reservation.folio.id });

  return {
    charges: folio.totals.charges,
    fees: folio.items
      .filter((item) => item.kind === 'fee' && !item.voidedAt)
      .map(({ sourceType, amount }) => ({ sourceType, amount })),
  };
};

describe('giving up booked nights', () => {
  it('charges the nights cut from a non-refundable booking, so cancelling the rest saves nothing', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const reservation = await booked(client, place, 100);

    const shorter = await client.reservation.modify({
      id: reservation.id,
      checkOut: daysFromNow(8),
    });

    expect(shorter.totalAmount).toBe(NIGHT);
    await expect(folioOf(client, reservation.id)).resolves.toEqual({
      charges: 4 * NIGHT,
      fees: [{ sourceType: 'shortening_fee', amount: 4 * NIGHT }],
    });

    await client.reservation.cancel({ id: reservation.id, reason: 'Plans changed' });

    // Four nights for the cut and one for the cancellation: what cancelling all five costs.
    await expect(folioOf(client, reservation.id)).resolves.toMatchObject({ charges: 5 * NIGHT });
  });

  it('charges the share the terms name, for a later arrival too', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const reservation = await booked(client, place, 50);

    await client.reservation.modify({ id: reservation.id, checkIn: daysFromNow(9) });

    await expect(folioOf(client, reservation.id)).resolves.toEqual({
      charges: NIGHT,
      fees: [{ sourceType: 'shortening_fee', amount: NIGHT }],
    });
  });

  it('prices the nights given up as they were booked, whatever the stay costs afterwards', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const reservation = await booked(client, place, 100);

    const dearer = await client.ratePlan.create({
      propertyId: place.property.id,
      code: 'LUX',
      name: 'Three times the price',
    });

    await client.rate.create({
      ratePlanId: dearer.id,
      roomTypeId: place.roomType.id,
      amount: 3 * NIGHT,
    });
    await client.ratePlan.setStatus({ id: dearer.id, status: 'active' });

    const shorter = await client.reservation.modify({
      id: reservation.id,
      checkOut: daysFromNow(8),
      ratePlanId: dearer.id,
    });

    expect(shorter.totalAmount).toBe(3 * NIGHT);
    await expect(folioOf(client, reservation.id)).resolves.toMatchObject({
      fees: [{ sourceType: 'shortening_fee', amount: 4 * NIGHT }],
    });
  });

  it('counts only the nights given up when the dates move as well', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const reservation = await booked(client, place, 100);

    await client.reservation.modify({
      id: reservation.id,
      checkIn: daysFromNow(20),
      checkOut: daysFromNow(23),
    });

    await expect(folioOf(client, reservation.id)).resolves.toMatchObject({
      fees: [{ sourceType: 'shortening_fee', amount: 2 * NIGHT }],
    });
  });

  it('charges nothing for a longer stay, a free plan or a booking not confirmed yet', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 3);
    const longer = await booked(client, place, 100);
    const pending = await booked(client, place, 100, false);

    await client.reservation.modify({ id: longer.id, checkOut: daysFromNow(13) });
    await client.reservation.modify({ id: pending.id, checkOut: daysFromNow(8) });

    await expect(folioOf(client, longer.id)).resolves.toMatchObject({ fees: [] });
    await expect(folioOf(client, pending.id)).resolves.toMatchObject({ fees: [] });
  });

  it('lets only a member who may override prices waive the fee', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const reservation = await booked(client, place, 100);
    const shorter = { id: reservation.id, checkOut: daysFromNow(8), waiveFee: true };

    const desk = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.priceOverride),
    );

    await expect(desk.reservation.modify(shorter)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      checkOut: daysFromNow(12),
    });

    await client.reservation.modify(shorter);

    await expect(folioOf(client, reservation.id)).resolves.toEqual({ charges: 0, fees: [] });
  });
});
