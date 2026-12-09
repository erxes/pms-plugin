import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { connectedHotel } from '#/test/channels.ts';
import { channexOf, fakeChannex } from '#/test/fake-channex.ts';
import { clientAs, daysFromNow, newOrg } from '#/test/helpers.ts';
import { JOB_TOKEN, runQueuedJobs, serveApi } from '#/test/jobs.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();

  return {
    ...sdk,
    verifyCoreJob: async (authorization: string | undefined, body: string) => {
      if (authorization !== `Bearer ${JOB_TOKEN}`) throw new Error('invalid signature');

      return PluginJobDelivery.parse(JSON.parse(body));
    },
  };
});

fakeChannex();

serveApi();

const LAST = daysFromNow(499);

const setUp = async () => {
  const org = newOrg();
  const client = clientAs(org);

  return { org, client, ...(await connectedHotel(client, org)) };
};

type SetUp = Awaited<ReturnType<typeof setUp>>;

const run = (from: string, to: string, fields: Record<string, unknown> = {}): unknown =>
  expect.objectContaining({ date_from: from, date_to: to, ...fields });

/** Maps the hotel's one room type and plan again, with rooms held back and a markup. */
const remap = async (hotel: SetUp, holdBack: number, markupPercent: number) => {
  const { client, org, connection, place, roomTypeId, ratePlanId } = hotel;

  await client.channel.map({
    id: connection.id,
    roomMaps: [{ roomTypeId: place.roomType.id, externalId: roomTypeId, holdBack }],
    rateMaps: [
      {
        roomTypeId: place.roomType.id,
        ratePlanId: place.plan.id,
        externalId: ratePlanId,
        markupPercent,
      },
    ],
  });
  await runQueuedJobs(org);
};

describe('the nights PMS offers an OTA', () => {
  it('holds rooms back from the count and adds the markup to the price', async () => {
    const hotel = await setUp();
    const sent = channexOf(hotel.key);

    await remap(hotel, 1, 10);

    expect(sent.availability.at(-1)).toEqual([run(daysFromNow(0), LAST, { availability: 1 })]);
    expect(sent.restrictions.at(-1)).toEqual([run(daysFromNow(0), LAST, { rate: '1100.00' })]);

    await remap(hotel, 5, -25);

    expect(sent.availability.at(-1)).toEqual([run(daysFromNow(0), LAST, { availability: 0 })]);
    expect(sent.restrictions.at(-1)).toEqual([run(daysFromNow(0), LAST, { rate: '750.00' })]);
  });

  it('closes a room type that is no longer active', async () => {
    const { org, client, key, place } = await setUp();
    const sent = channexOf(key);

    await client.roomType.update({ id: place.roomType.id, status: 'inactive' });
    await runQueuedJobs(org);

    expect(sent.availability.at(-1)).toEqual([run(daysFromNow(0), LAST, { availability: 0 })]);
    expect(sent.restrictions.at(-1)).toEqual([run(daysFromNow(0), LAST, { stop_sell: true })]);
  });

  it('stops selling a plan that is no longer active', async () => {
    const { org, client, key, place } = await setUp();
    const sent = channexOf(key);

    await client.ratePlan.setStatus({ id: place.plan.id, status: 'inactive' });
    await runQueuedJobs(org);

    expect(sent.restrictions.at(-1)).toEqual([run(daysFromNow(0), LAST, { stop_sell: true })]);
    expect(sent.availability).toHaveLength(1);
  });

  it('sends the longer minimum stay and the shorter maximum of the plan and a restriction', async () => {
    const hotel = await setUp();
    const { org, client, key, place } = hotel;
    const sent = channexOf(key);

    await client.ratePlan.update({ id: place.plan.id, minStay: 2, maxStay: 10 });
    await runQueuedJobs(org);

    expect(sent.restrictions.at(-1)).toEqual([
      {
        property_id: hotel.connection.externalId,
        rate_plan_id: hotel.ratePlanId,
        date_from: daysFromNow(0),
        date_to: LAST,
        min_stay_arrival: 2,
        max_stay: 10,
      },
    ]);

    await client.restriction.create({
      propertyId: place.property.id,
      dateFrom: daysFromNow(5),
      dateTo: daysFromNow(6),
      minStay: 3,
      maxStay: 5,
    });
    await client.restriction.create({
      propertyId: place.property.id,
      dateFrom: daysFromNow(8),
      dateTo: daysFromNow(8),
      minStay: 1,
      maxStay: 20,
    });
    await client.restriction.create({
      propertyId: place.property.id,
      dateFrom: LAST,
      dateTo: LAST,
      closedToArrival: true,
    });
    await runQueuedJobs(org);

    expect(sent.restrictions.at(-1)).toEqual([
      run(daysFromNow(5), daysFromNow(6), { min_stay_arrival: 3, max_stay: 5 }),
      {
        property_id: hotel.connection.externalId,
        rate_plan_id: hotel.ratePlanId,
        date_from: LAST,
        date_to: LAST,
        closed_to_arrival: true,
      },
    ]);
  });
});
