import { describe, expect, it } from 'vite-plus/test';
import { clientAs, daysFromNow, hotel, newOrg, NIGHT } from '#/test/helpers.ts';

describe('readiness', () => {
  it('reads a hotel with a room and an active price as ready', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    expect(await client.report.readiness({ propertyId: place.property.id })).toEqual({
      ready: true,
      ratePlans: 1,
      roomTypes: [
        {
          id: place.roomType.id,
          code: 'STD',
          name: 'Standard',
          rooms: 1,
          price: 'ready',
          from: null,
          ratePlanId: place.plan.id,
        },
      ],
    });
  });

  it('names what a new room type lacks: rooms, then a price', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    const suite = await client.roomType.create({
      propertyId: place.property.id,
      code: 'SUI',
      name: 'Suite',
    });

    const readiness = await client.report.readiness({ propertyId: place.property.id });

    expect(readiness.ready).toBe(true);
    expect(readiness.roomTypes.find((type) => type.id === suite.id)).toMatchObject({
      rooms: 0,
      price: 'missing',
      ratePlanId: place.plan.id,
    });
  });

  it('tells a price in a draft plan from a missing one', async () => {
    const client = clientAs(newOrg());

    const property = await client.property.create({
      code: 'DRAFT',
      name: 'Draft Hotel',
      timezone: 'UTC',
      currency: 'MNT',
    });

    const type = await client.roomType.create({
      propertyId: property.id,
      code: 'STD',
      name: 'Standard',
    });

    await client.room.create({ propertyId: property.id, roomTypeId: type.id, number: '101' });

    const plan = await client.ratePlan.create({
      propertyId: property.id,
      code: 'BAR',
      name: 'Best available',
    });

    await client.ratePlan.setStatus({ id: plan.id, status: 'draft' });
    await client.rate.create({ ratePlanId: plan.id, roomTypeId: type.id, amount: NIGHT });

    expect(await client.report.readiness({ propertyId: property.id })).toMatchObject({
      ready: false,
      roomTypes: [{ rooms: 1, price: 'inactive', ratePlanId: plan.id }],
    });
  });

  it('gives the first night of a price that starts later', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    const later = await client.roomType.create({
      propertyId: place.property.id,
      code: 'LAT',
      name: 'Later',
    });

    await client.room.create({
      propertyId: place.property.id,
      roomTypeId: later.id,
      number: '201',
    });

    await client.rate.create({
      ratePlanId: place.plan.id,
      roomTypeId: later.id,
      amount: NIGHT,
      dateFrom: daysFromNow(5),
    });

    const readiness = await client.report.readiness({ propertyId: place.property.id });

    expect(readiness.roomTypes.find((type) => type.id === later.id)).toMatchObject({
      rooms: 1,
      price: 'later',
      from: daysFromNow(5),
    });
  });

  it('counts no archived room', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    await client.room.archive({ id: place.rooms[0]?.id ?? '' });

    expect(await client.report.readiness({ propertyId: place.property.id })).toMatchObject({
      ready: false,
      roomTypes: [{ rooms: 0, price: 'ready' }],
    });
  });
});
