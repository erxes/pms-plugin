import { describe, expect, it } from 'vite-plus/test';
import { clientAs, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

describe('changing a reservation', () => {
  it('will not move it to a room type that is no longer sold', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const reservation = await client.reservation.create({ ...stayOf(place, 3, 4) });

    const retired = await client.roomType.create({
      propertyId: place.property.id,
      code: 'OLD',
      name: 'Old wing',
    });

    await client.rate.create({ ratePlanId: place.plan.id, roomTypeId: retired.id, amount: NIGHT });
    await client.roomType.update({ id: retired.id, status: 'inactive' });

    await expect(
      client.reservation.modify({ id: reservation.id, roomTypeId: retired.id }),
    ).rejects.toMatchObject({ code: 'WRONG_STATUS', data: { status: 'inactive' } });
  });
});
