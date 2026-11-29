import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { describe, expect, it, vi } from 'vite-plus/test';
import { connectedHotel } from '#/test/channels.ts';
import { channexOf, fakeChannex } from '#/test/fake-channex.ts';
import { clientAs, daysFromNow, newOrg, stayOf } from '#/test/helpers.ts';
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

const run = (from: string, to: string, fields: Record<string, unknown> = {}): unknown =>
  expect.objectContaining({ date_from: from, date_to: to, ...fields });

/** A hotel selling two room types, the first under two plans: three priced pairs. */
const twoTypes = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const hotel = await connectedHotel(client, org);
  const { place, connection } = hotel;

  const deluxe = await client.roomType.create({
    propertyId: place.property.id,
    code: 'DLX',
    name: 'Deluxe',
  });

  await client.room.create({ propertyId: place.property.id, roomTypeId: deluxe.id, number: '201' });
  await client.rate.create({ ratePlanId: place.plan.id, roomTypeId: deluxe.id, amount: 200_000 });

  const flex = await client.ratePlan.create({
    propertyId: place.property.id,
    code: 'FLX',
    name: 'Flexible',
  });

  await client.rate.create({ ratePlanId: flex.id, roomTypeId: place.roomType.id, amount: 120_000 });
  await client.ratePlan.setStatus({ id: flex.id, status: 'active' });

  /** Sorted, so the standard rooms' nights go before the deluxe ones. */
  const ids = { standard: 'cx-a', deluxe: 'cx-b', deluxeBar: 'cx-deluxe-bar', flex: 'cx-flex' };

  await client.channel.map({
    id: connection.id,
    roomMaps: [
      { roomTypeId: place.roomType.id, externalId: ids.standard, holdBack: 0 },
      { roomTypeId: deluxe.id, externalId: ids.deluxe, holdBack: 0 },
    ],
    rateMaps: [
      {
        roomTypeId: place.roomType.id,
        ratePlanId: place.plan.id,
        externalId: hotel.ratePlanId,
        markupPercent: 0,
      },
      {
        roomTypeId: deluxe.id,
        ratePlanId: place.plan.id,
        externalId: ids.deluxeBar,
        markupPercent: 0,
      },
      {
        roomTypeId: place.roomType.id,
        ratePlanId: flex.id,
        externalId: ids.flex,
        markupPercent: 0,
      },
    ],
  });
  await runQueuedJobs(org);

  return { org, client, ...hotel, deluxe, flex, ids };
};

describe('a connection selling several room types and plans', () => {
  it('sends each room type its own rooms and each plan its own price', async () => {
    const { key, ratePlanId, ids } = await twoTypes();
    const sent = channexOf(key);

    expect(sent.availability.at(-1)).toEqual(
      expect.arrayContaining([
        run(daysFromNow(0), LAST, { room_type_id: ids.standard, availability: 2 }),
        run(daysFromNow(0), LAST, { room_type_id: ids.deluxe, availability: 1 }),
      ]),
    );
    expect(sent.availability.at(-1)).toHaveLength(2);
    expect(sent.restrictions.at(-1)).toEqual(
      expect.arrayContaining([
        run(daysFromNow(0), LAST, { rate_plan_id: ratePlanId, rate: '1000.00' }),
        run(daysFromNow(0), LAST, { rate_plan_id: ids.deluxeBar, rate: '2000.00' }),
        run(daysFromNow(0), LAST, { rate_plan_id: ids.flex, rate: '1200.00' }),
      ]),
    );
    expect(sent.restrictions.at(-1)).toHaveLength(3);
  });

  it('does not join the last night of one room type to the first of the next', async () => {
    const { org, client, key, place, deluxe, ids } = await twoTypes();
    const sent = channexOf(key);
    const pushes = sent.availability.length;

    await client.reservation.create({ ...stayOf(place, 10, 11), confirm: true });
    await client.reservation.create({ ...stayOf(place, 10, 11), confirm: true });
    await client.reservation.create({
      ...stayOf(place, 11, 12),
      roomTypeId: deluxe.id,
      confirm: true,
    });
    await runQueuedJobs(org);

    expect(sent.availability.slice(pushes)).toEqual([
      [
        run(daysFromNow(10), daysFromNow(10), { room_type_id: ids.standard, availability: 0 }),
        run(daysFromNow(11), daysFromNow(11), { room_type_id: ids.deluxe, availability: 0 }),
      ],
    ]);
  });

  it('remembers every night it sent, so the next push sends only what changed', async () => {
    const { org, client, key, place, flex, ids } = await twoTypes();
    const sent = channexOf(key);
    const pushes = sent.restrictions.length;

    await client.rate.create({
      ratePlanId: flex.id,
      roomTypeId: place.roomType.id,
      dateFrom: LAST,
      dateTo: LAST,
      amount: 130_000,
    });
    await runQueuedJobs(org);

    expect(sent.restrictions.slice(pushes)).toEqual([
      [run(LAST, LAST, { rate_plan_id: ids.flex, rate: '1300.00' })],
    ]);
  });
});
