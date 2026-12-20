import { describe, expect, it } from 'vite-plus/test';
import {
  type Client,
  clientAs,
  daysFromNow,
  type Hotel,
  hotel,
  newOrg,
  NIGHT,
} from '#/test/helpers.ts';

const planWith = async (
  client: Client,
  place: Hotel,
  code: string,
  mealPlan: 'breakfast' | 'half_board',
) => {
  const plan = await client.ratePlan.create({
    propertyId: place.property.id,
    code,
    name: code,
    mealPlan,
  });

  await client.rate.create({ ratePlanId: plan.id, roomTypeId: place.roomType.id, amount: NIGHT });
  await client.ratePlan.setStatus({ id: plan.id, status: 'active' });

  return plan;
};

const stay = (place: Hotel) => ({
  propertyId: place.property.id,
  checkIn: daysFromNow(5),
  checkOut: daysFromNow(7),
  adults: 2,
});

describe('what each offer says', () => {
  it('says a room type is too small for the party instead of failing the search', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    const family = await client.roomType.create({
      propertyId: place.property.id,
      code: 'FAM',
      name: 'Family',
      maxAdults: 4,
      maxChildren: 2,
      maxOccupancy: 4,
    });

    const single = await client.roomType.create({
      propertyId: place.property.id,
      code: 'SGL',
      name: 'Single',
      baseOccupancy: 1,
      maxAdults: 1,
      maxOccupancy: 1,
    });

    await client.rate.create({ ratePlanId: place.plan.id, roomTypeId: family.id, amount: NIGHT });
    await client.rate.create({ ratePlanId: place.plan.id, roomTypeId: single.id, amount: NIGHT });

    const { items } = await client.availability.search({
      propertyId: place.property.id,
      checkIn: daysFromNow(5),
      checkOut: daysFromNow(6),
      adults: 2,
      children: 2,
    });

    const offer = (code: string) => items.find((item) => item.roomType.code === code)?.offers[0];

    expect(offer('FAM')).toMatchObject({ price: { roomTotal: NIGHT }, unavailable: null });
    expect(offer('STD')?.price).toBeNull();
    expect(offer('STD')?.unavailable).toBe(
      'Standard takes at most 2 adults, 0 children and 2 guests in all: too small for 2 adults and 2 children',
    );
    expect(offer('SGL')?.unavailable).toBe(
      'Single takes at most 1 adult, 0 children and 1 guest in all: too small for 2 adults and 2 children',
    );
  });

  it('says what each offer includes and keeps the plans with breakfast or more when asked', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const breakfast = await planWith(client, place, 'BB', 'breakfast');
    const halfBoard = await planWith(client, place, 'HB', 'half_board');

    const all = await client.availability.search(stay(place));

    expect(
      all.items[0]?.offers.map(({ ratePlanCode, mealPlan }) => [ratePlanCode, mealPlan]),
    ).toEqual([
      ['BB', 'breakfast'],
      ['BAR', 'room_only'],
      ['HB', 'half_board'],
    ]);

    const withBreakfast = await client.availability.search({
      ...stay(place),
      mealPlan: 'breakfast',
    });

    expect(withBreakfast.items).toMatchObject([
      {
        roomType: { id: place.roomType.id },
        available: 2,
        offers: [
          { ratePlanId: breakfast.id, mealPlan: 'breakfast', unavailable: null },
          { ratePlanId: halfBoard.id, mealPlan: 'half_board', unavailable: null },
        ],
      },
    ]);
  });

  it('finds no room when no plan has the meals asked for', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    const found = await client.availability.search({ ...stay(place), mealPlan: 'breakfast' });

    expect(found.items).toEqual([]);
  });
});
