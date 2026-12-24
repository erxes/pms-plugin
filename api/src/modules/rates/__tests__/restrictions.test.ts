import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { booker } from '#/test/booking.ts';
import {
  type Client,
  type Hotel,
  auditEntriesOf,
  clientAs,
  daysFromNow,
  hotel,
  newOrg,
  NIGHT,
  stayOf,
} from '#/test/helpers.ts';
import { addMember } from '#/test/fake-team.ts';
import { servedApp, websiteCaller, websiteKey } from '#/test/website.ts';

const portal = websiteCaller(servedApp());

const book = (client: Client, place: Hotel, from: number, to: number, ratePlanId?: string) =>
  client.reservation.create({
    ...stayOf(place, from, to),
    ratePlanId: ratePlanId ?? place.plan.id,
    confirm: true,
  });

/** What the desk's search says of each plan for the stay: null when it sells. */
const refusals = async (client: Client, place: Hotel, from: number, to: number) =>
  (await client.availability.search(stayOf(place, from, to))).items[0]?.offers.map(
    (offer) => offer.unavailable,
  );

const onDay = (day: number) => ({ dateFrom: daysFromNow(day), dateTo: daysFromNow(day) });

describe('rate restrictions', () => {
  it('keep to the strictest row on the arrival night', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const propertyId = place.property.id;

    await client.restriction.create({
      propertyId,
      dateFrom: daysFromNow(10),
      dateTo: daysFromNow(20),
      minStay: 2,
      maxStay: 5,
    });
    await client.restriction.create({
      propertyId,
      ratePlanId: place.plan.id,
      roomTypeId: place.roomType.id,
      dateFrom: daysFromNow(10),
      dateTo: daysFromNow(12),
      minStay: 3,
      maxStay: 4,
    });

    await expect(book(client, place, 10, 12)).rejects.toMatchObject({
      code: 'STAY_LENGTH',
      data: { minStay: 3 },
    });
    await expect(book(client, place, 10, 15)).rejects.toMatchObject({
      code: 'STAY_LENGTH',
      data: { maxStay: 4 },
    });
    await expect(refusals(client, place, 10, 12)).resolves.toEqual([
      `Stays arriving on ${daysFromNow(10)} need at least 3 nights`,
    ]);
    await expect(book(client, place, 10, 13)).resolves.toMatchObject({ status: 'confirmed' });
    await expect(book(client, place, 15, 16)).rejects.toMatchObject({
      code: 'STAY_LENGTH',
      data: { minStay: 2 },
    });
    await expect(book(client, place, 15, 17)).resolves.toMatchObject({ status: 'confirmed' });
    await expect(book(client, place, 9, 10)).resolves.toMatchObject({ status: 'confirmed' });
  });

  it('close a night to sale, to arrivals, to departures or on chosen weekdays', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const propertyId = place.property.id;

    await client.restriction.create({ propertyId, ...onDay(30), stopSell: true });
    await client.restriction.create({ propertyId, ...onDay(40), closedToArrival: true });
    await client.restriction.create({ propertyId, ...onDay(45), closedToDeparture: true });
    await client.restriction.create({
      propertyId,
      dateFrom: daysFromNow(50),
      dateTo: daysFromNow(63),
      daysOfWeek: [new Date(`${daysFromNow(50)}T00:00:00Z`).getUTCDay()],
      stopSell: true,
    });

    const refused = (from: number, to: number, field: string, day: number) =>
      expect(book(client, place, from, to)).rejects.toMatchObject({
        code: 'CLOSED',
        data: { field, date: daysFromNow(day) },
      });

    await refused(29, 31, 'stopSell', 30);
    await expect(refusals(client, place, 29, 31)).resolves.toEqual([
      `This rate is not sold on ${daysFromNow(30)}`,
    ]);
    await refused(40, 42, 'closedToArrival', 40);
    await refused(43, 45, 'closedToDeparture', 45);
    await refused(56, 58, 'stopSell', 57);

    await Promise.all(
      [
        [39, 41],
        [43, 46],
        [51, 57],
      ].map(([from = 0, to = 0]) =>
        expect(book(client, place, from, to)).resolves.toMatchObject({ status: 'confirmed' }),
      ),
    );
  });

  it('bind the plans derived from a closed plan, and only the room type they name', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const propertyId = place.property.id;

    const members = await client.ratePlan.create({
      propertyId,
      code: 'MEM',
      name: 'Members',
      parentId: place.plan.id,
      adjustPercent: -10,
    });

    await client.ratePlan.setStatus({ id: members.id, status: 'active' });

    const deluxe = await client.roomType.create({ propertyId, code: 'DLX', name: 'Deluxe' });

    await client.room.create({ propertyId, roomTypeId: deluxe.id, number: '201' });
    await client.rate.create({ ratePlanId: place.plan.id, roomTypeId: deluxe.id, amount: NIGHT });

    await client.restriction.create({
      propertyId,
      ratePlanId: place.plan.id,
      ...onDay(10),
      stopSell: true,
    });
    await client.restriction.create({
      propertyId,
      ratePlanId: members.id,
      ...onDay(20),
      stopSell: true,
    });
    await client.restriction.create({
      propertyId,
      roomTypeId: deluxe.id,
      ...onDay(30),
      stopSell: true,
    });

    await expect(book(client, place, 10, 11, members.id)).rejects.toMatchObject({ code: 'CLOSED' });
    await expect(book(client, place, 20, 21, members.id)).rejects.toMatchObject({ code: 'CLOSED' });
    await expect(book(client, place, 20, 21)).resolves.toMatchObject({ status: 'confirmed' });
    await expect(book(client, place, 30, 31)).resolves.toMatchObject({ status: 'confirmed' });
    await expect(book(client, { ...place, roomType: deluxe }, 30, 31)).rejects.toMatchObject({
      code: 'CLOSED',
      data: { field: 'stopSell' },
    });
  });

  it('bind the desk and the website when everywhere, and neither when only for channels', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 3);
    const propertyId = place.property.id;
    const key = await websiteKey(client, propertyId);

    const query = new URLSearchParams({
      propertyId,
      checkIn: daysFromNow(10),
      checkOut: daysFromNow(12),
    });

    const offers = async () => {
      const { body } = await portal(`/availability?${query.toString()}`, key);

      return body;
    };

    await client.restriction.create({
      propertyId,
      appliesTo: 'channels',
      dateFrom: daysFromNow(10),
      dateTo: daysFromNow(12),
      stopSell: true,
    });

    await expect(book(client, place, 10, 12)).resolves.toMatchObject({ status: 'confirmed' });
    await expect(offers()).resolves.toMatchObject({ items: [{ offers: [{ unavailable: null }] }] });
    expect((await booker(portal)(key, place, place.plan.id, 'open')).status).toBe(200);

    await client.restriction.create({
      propertyId,
      dateFrom: daysFromNow(11),
      dateTo: daysFromNow(11),
      stopSell: true,
    });

    await expect(book(client, place, 10, 12)).rejects.toMatchObject({ code: 'CLOSED' });
    await expect(offers()).resolves.toMatchObject({
      items: [{ offers: [{ unavailable: `This rate is not sold on ${daysFromNow(11)}` }] }],
    });

    const refused = await booker(portal)(key, place, place.plan.id, 'closed');

    expect(refused).toMatchObject({ status: 409, body: { code: 'CLOSED' } });
  });
});

describe('editing restrictions', () => {
  it('lists, replaces and removes them, and records each change', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const propertyId = place.property.id;

    const created = await client.restriction.create({
      propertyId,
      dateFrom: daysFromNow(10),
      dateTo: daysFromNow(12),
      stopSell: true,
    });

    expect(created).toMatchObject({
      propertyId,
      ratePlanId: null,
      roomTypeId: null,
      appliesTo: 'everywhere',
      daysOfWeek: null,
      stopSell: true,
      minStay: null,
    });
    await expect(
      client.restriction.list({ propertyId, from: daysFromNow(12), to: daysFromNow(20) }),
    ).resolves.toEqual({ items: [created] });
    await expect(client.restriction.list({ propertyId, from: daysFromNow(13) })).resolves.toEqual({
      items: [],
    });

    const replaced = await client.restriction.update({
      id: created.id,
      dateFrom: daysFromNow(10),
      dateTo: daysFromNow(12),
      minStay: 2,
    });

    expect(replaced).toMatchObject({ stopSell: false, minStay: 2 });
    await expect(client.restriction.get({ id: created.id })).resolves.toEqual(replaced);
    await expect(clientAs(newOrg()).restriction.get({ id: created.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(book(client, place, 10, 12)).resolves.toMatchObject({ status: 'confirmed' });
    await expect(client.restriction.remove({ id: created.id })).resolves.toEqual({
      id: created.id,
    });
    await expect(client.restriction.list({ propertyId })).resolves.toEqual({ items: [] });
    await expect(client.restriction.get({ id: created.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(book(client, place, 10, 11)).resolves.toMatchObject({ status: 'confirmed' });

    const changes = (await auditEntriesOf(org)).filter(
      ({ action }) => action === 'pms.restriction.changed',
    );

    expect(changes.map(({ targetId }) => targetId)).toEqual([propertyId, propertyId, propertyId]);
  });

  it('refuse a restriction that limits nothing, ends before it starts or names another property', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const other = await hotel(client);
    const propertyId = place.property.id;
    const days = { propertyId, dateFrom: daysFromNow(10), dateTo: daysFromNow(12) };

    await expect(client.restriction.create(days)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      client.restriction.create({ ...days, dateTo: daysFromNow(9), stopSell: true }),
    ).rejects.toMatchObject({ code: 'ENDS_BEFORE_START' });
    await expect(
      client.restriction.create({ ...days, minStay: 4, maxStay: 3 }),
    ).rejects.toMatchObject({ code: 'MIN_STAY_ABOVE_MAX' });
    await expect(
      client.restriction.create({ ...days, ratePlanId: other.plan.id, stopSell: true }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'ratePlanId' } });
    await expect(
      client.restriction.create({ ...days, roomTypeId: other.roomType.id, stopSell: true }),
    ).rejects.toMatchObject({ code: 'WRONG_PROPERTY', data: { field: 'roomTypeId' } });
    await expect(client.restriction.remove({ id: 'no-such-restriction' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'restriction' },
    });
    await expect(
      clientAs(org, [PERMISSIONS.view]).restriction.create({ ...days, stopSell: true }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    // A viewer works in the property they are assigned to: the organisation has two.
    const viewer = 'viewer-1';

    addMember(org, viewer);

    await clientAs(org, undefined, `owner-${org}`, 'owner').staff.assign({
      userId: viewer,
      propertyId,
    });
    await expect(
      clientAs(org, [PERMISSIONS.view], viewer).restriction.list({ propertyId }),
    ).resolves.toEqual({ items: [] });
  });
});
