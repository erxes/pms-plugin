import { z } from 'zod';
import { type Client, daysFromNow, type Hotel, NIGHT } from './helpers.ts';
import type { websiteCaller } from './website.ts';

export const guest = { firstName: 'Saraa', lastName: 'Bat', email: 'saraa@example.com' };

export const holdFor = (place: Hotel, idempotencyKey: string, from = 10, to = 12) => ({
  propertyId: place.property.id,
  roomTypeId: place.roomType.id,
  checkIn: daysFromNow(from),
  checkOut: daysFromNow(to),
  idempotencyKey,
});

export const depositPlan = async (client: Client, place: Hotel, depositPercent: number) => {
  const plan = await client.ratePlan.create({
    propertyId: place.property.id,
    code: 'DEP',
    name: 'Pay a deposit',
    depositPercent,
    cancellationPolicy: [{ withinDays: 365, penaltyPercent: 50 }],
  });

  await client.rate.create({ ratePlanId: plan.id, roomTypeId: place.roomType.id, amount: NIGHT });
  await client.ratePlan.setStatus({ id: plan.id, status: 'active' });

  return plan;
};

export const Hold = z.object({ id: z.string() });
export const Booked = z.object({ number: z.string(), code: z.string(), status: z.string() });

export const booker =
  (call: ReturnType<typeof websiteCaller>) =>
  async (key: string, place: Hotel, ratePlanId: string, tag: string) => {
    const hold = Hold.parse((await call('/holds', key, holdFor(place, `hold-${tag}`))).body);

    return call('/reservations', key, {
      holdId: hold.id,
      ratePlanId,
      adults: 2,
      guest,
      idempotencyKey: `reserve-${tag}`,
    });
  };
