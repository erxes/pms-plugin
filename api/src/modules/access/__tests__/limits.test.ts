import type { PluginMember } from '@erxes/plugin-sdk';
import { createRouterClient } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { router } from '#/router.ts';
import { startsMto } from '#/test/fake-mto.ts';
import { clientAs, guest, hotel, memberAs, newOrg, stayOf } from '#/test/helpers.ts';

const startMto = startsMto();

/** A client in a new SaaS organisation on `tier`, its MTO membership active so it is open. */
const onTier = async (tier: 'free' | 'starter' | 'plus' | 'pro') => {
  const member: PluginMember = { ...memberAs(newOrg()), saas: true, tier };
  const mto = await startMto();

  mto.state.membership = { active: true, status: 'active', validUntil: null };
  await clientAs(member.orgId).mto.connect({ code: mto.code });

  return createRouterClient(router, { context: { member } });
};

const planLimit = (record: string, max: number, tier = 'starter') => ({
  defined: true,
  code: 'PLAN_LIMIT',
  status: 402,
  data: { record, max, tier },
});

const property = (code: string) => ({ code, name: code, timezone: 'UTC', currency: 'MNT' });

describe('plan limits', () => {
  it('holds one property on Free', async () => {
    const client = await onTier('free');

    await client.property.create(property('ONE'));

    await expect(client.property.create(property('TWO'))).rejects.toMatchObject(
      planLimit('property', 1, 'plus'),
    );
  });

  it('holds five room types, rooms and rate plans, refusing a batch that goes past', async () => {
    const client = await onTier('free');
    const place = await hotel(client, 2);
    const propertyId = place.property.id;
    const roomTypeId = place.roomType.id;

    await expect(
      client.room.createMany({ propertyId, roomTypeId, numbers: ['1', '2', '3', '4'] }),
    ).rejects.toMatchObject(planLimit('room', 5));
    await client.room.createMany({ propertyId, roomTypeId, numbers: ['1', '2', '3'] });
    await expect(client.room.create({ propertyId, roomTypeId, number: '4' })).rejects.toMatchObject(
      planLimit('room', 5),
    );

    await client.roomType.createMany({
      propertyId,
      roomTypes: ['A', 'B', 'C', 'D'].map((code) => ({ code, name: code })),
    });
    await expect(
      client.roomType.create({ propertyId, code: 'E', name: 'E' }),
    ).rejects.toMatchObject(planLimit('room_type', 5));

    await Promise.all(
      ['P2', 'P3', 'P4', 'P5'].map((code) =>
        client.ratePlan.create({ propertyId, code, name: code }),
      ),
    );
    await expect(
      client.ratePlan.create({ propertyId, code: 'P6', name: 'P6' }),
    ).rejects.toMatchObject(planLimit('rate_plan', 5));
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
    ).rejects.toMatchObject(planLimit('reservation', 5));
  });

  it('counts two adds at once in turn', async () => {
    const client = await onTier('free');

    const results = await Promise.allSettled([
      client.property.create(property('ONE')),
      client.property.create(property('TWO')),
    ]);

    expect(results.map((result) => result.status).toSorted()).toEqual(['fulfilled', 'rejected']);
  });

  it('holds one property on Starter and no other limit', async () => {
    const client = await onTier('starter');
    const place = await hotel(client, 6);

    await expect(client.property.create(property('TWO'))).rejects.toMatchObject(
      planLimit('property', 1, 'plus'),
    );
    await expect(
      client.room.create({
        propertyId: place.property.id,
        roomTypeId: place.roomType.id,
        number: '201',
      }),
    ).resolves.toMatchObject({ number: '201' });
  });

  it('holds five properties on Plus and any number on Pro', async () => {
    const plus = await onTier('plus');

    await Promise.all(
      ['A', 'B', 'C', 'D', 'E'].map((code) => plus.property.create(property(code))),
    );
    await expect(plus.property.create(property('F'))).rejects.toMatchObject(
      planLimit('property', 5, 'pro'),
    );

    const pro = await onTier('pro');

    await Promise.all(['A', 'B', 'C', 'D', 'E'].map((code) => pro.property.create(property(code))));
    await expect(pro.property.create(property('F'))).resolves.toMatchObject({ code: 'F' });
  });
});
