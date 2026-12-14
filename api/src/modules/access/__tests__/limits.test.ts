import type { PluginMember } from '@erxes/plugin-sdk';
import { createRouterClient } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { router } from '#/router.ts';
import { startsMto } from '#/test/fake-mto.ts';
import { clientAs, guest, hotel, memberAs, newOrg, stayOf } from '#/test/helpers.ts';

const startMto = startsMto();

/** A client in a new erxes.io organisation on `tier`, its MTO membership active so it is open. */
const onTier = async (tier: 'free' | 'starter') => {
  const member: PluginMember = { ...memberAs(newOrg()), saas: true, tier };
  const mto = await startMto();

  mto.state.membership = { active: true, status: 'active', validUntil: null };
  await clientAs(member.orgId).mto.connect({ code: mto.code });

  return createRouterClient(router, { context: { member } });
};

const freeLimit = (record: string, max: number) => ({
  defined: true,
  code: 'FREE_LIMIT',
  status: 402,
  data: { record, max },
});

const property = (code: string) => ({ code, name: code, timezone: 'UTC', currency: 'MNT' });

describe('the Free tier', () => {
  it('holds one property', async () => {
    const client = await onTier('free');

    await client.property.create(property('ONE'));

    await expect(client.property.create(property('TWO'))).rejects.toMatchObject(
      freeLimit('property', 1),
    );
  });

  it('holds five room types, rooms and rate plans, refusing a batch that goes past', async () => {
    const client = await onTier('free');
    const place = await hotel(client, 2);
    const propertyId = place.property.id;
    const roomTypeId = place.roomType.id;

    await expect(
      client.room.createMany({ propertyId, roomTypeId, numbers: ['1', '2', '3', '4'] }),
    ).rejects.toMatchObject(freeLimit('room', 5));
    await client.room.createMany({ propertyId, roomTypeId, numbers: ['1', '2', '3'] });
    await expect(client.room.create({ propertyId, roomTypeId, number: '4' })).rejects.toMatchObject(
      freeLimit('room', 5),
    );

    await client.roomType.createMany({
      propertyId,
      roomTypes: ['A', 'B', 'C', 'D'].map((code) => ({ code, name: code })),
    });
    await expect(
      client.roomType.create({ propertyId, code: 'E', name: 'E' }),
    ).rejects.toMatchObject(freeLimit('room_type', 5));

    await Promise.all(
      ['P2', 'P3', 'P4', 'P5'].map((code) =>
        client.ratePlan.create({ propertyId, code, name: code }),
      ),
    );
    await expect(
      client.ratePlan.create({ propertyId, code: 'P6', name: 'P6' }),
    ).rejects.toMatchObject(freeLimit('rate_plan', 5));
  });

  it('holds five reservations, cancelled ones counting', async () => {
    const client = await onTier('free');
    const place = await hotel(client, 1);

    const [first] = await Promise.all(
      [0, 1, 2, 3, 4].map((night) =>
        client.reservation.create({ ...stayOf(place, night, night + 1), guests: [guest] }),
      ),
    );

    await client.reservation.cancel({ id: first?.id ?? '', reason: 'Plans changed' });

    await expect(
      client.reservation.create({ ...stayOf(place, 9, 10), guests: [guest] }),
    ).rejects.toMatchObject(freeLimit('reservation', 5));
  });

  it('counts two adds at once in turn', async () => {
    const client = await onTier('free');

    const results = await Promise.allSettled([
      client.property.create(property('ONE')),
      client.property.create(property('TWO')),
    ]);

    expect(results.map((result) => result.status).toSorted()).toEqual(['fulfilled', 'rejected']);
  });

  it('leaves Starter without a limit', async () => {
    const client = await onTier('starter');

    await client.property.create(property('ONE'));

    await expect(client.property.create(property('TWO'))).resolves.toMatchObject({ code: 'TWO' });
  });
});
