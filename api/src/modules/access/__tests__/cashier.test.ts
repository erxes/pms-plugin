import type { PluginMember } from '@erxes/plugin-sdk';
import { createRouterClient } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { inOrder } from '#/lib/sequence.ts';
import { router } from '#/router.ts';
import { ALL, clientAs, givePmsRole, hotel, memberAs, newOrg } from '#/test/helpers.ts';
import { addMember } from '#/test/fake-team.ts';

const POS = ['pms.check.view', 'pms.check.work', 'pms.check.pay'];

/** An hour on 15 January 2030 at the test hotel, which keeps UTC. */
const at = (hour: number) => new Date(Date.UTC(2030, 0, 15, hour));

const refusedFor = (permission: string) => ({ code: 'NOT_ALLOWED', data: { permission } });

/** A member signed in as they are: their rights come from what PMS gave them. */
const signedIn = (member: PluginMember) => createRouterClient(router, { context: { member } });

/** A hotel with a restaurant and a bar, each with an open check for 11 000 (10 000 and 10% tax). */
const restaurants = async () => {
  const org = newOrg();
  const owner = clientAs(org, ALL, `owner-${org}`, 'owner');
  const place = await hotel(owner);
  const propertyId = place.property.id;

  addMember(org, 'cashier');

  await owner.settings.update({ propertyId, taxPercent: 10, taxIncluded: false });

  const outlet = async (name: string) => {
    const made = await owner.outlet.create({ propertyId, name });
    const soup = await owner.outlet.addItem({ outletId: made.id, name: 'Soup', price: 10_000_00 });
    const check = await owner.check.open({ outletId: made.id });

    await owner.check.addLine({ checkId: check.id, itemId: soup.id });

    return { outlet: made, check };
  };

  return {
    org,
    owner,
    propertyId,
    restaurant: await outlet('Restaurant'),
    bar: await outlet('Bar'),
  };
};

const idsOf = async (list: Promise<{ items: { id: string }[] }>) =>
  (await list).items.map(({ id }) => id);

const cash = (id: string) => ({
  id,
  payments: [{ method: 'cash' as const, amount: 11_000_00 }],
  idempotencyKey: `pay-${id}`,
});

describe('PMS roles decide what a member may do', () => {
  it('refuses a member PMS gave no role, whatever core’s role grants', async () => {
    const { org, owner, propertyId, restaurant } = await restaurants();

    addMember(org, 'nobody');
    await owner.staff.assign({ userId: 'nobody', propertyId });

    const nobody = signedIn(memberAs(org, ALL, 'nobody'));

    await expect(nobody.check.pay(cash(restaurant.check.id))).rejects.toMatchObject({
      defined: true,
      code: 'NOT_ALLOWED',
    });
    await expect(owner.check.get({ id: restaurant.check.id })).resolves.toMatchObject({
      status: 'open',
    });
  });

  it('lets a cashier pay checks only at the outlet they work at', async () => {
    const { org, owner, propertyId, restaurant, bar } = await restaurants();

    const cashierRole = (await owner.role.list()).items.find(
      (role) => role.presetKey === 'cashier',
    );

    expect(cashierRole?.permissions).toEqual(expect.arrayContaining(POS));

    await expect(
      owner.staff.assign({
        userId: 'cashier',
        propertyId,
        roleId: cashierRole?.id ?? '',
        outletIds: [restaurant.outlet.id],
      }),
    ).resolves.toEqual({
      userId: 'cashier',
      propertyId,
      roleId: cashierRole?.id,
      outletIds: [restaurant.outlet.id],
    });

    // Core's role for them grants nothing in PMS; their PMS role does.
    const cashier = signedIn(memberAs(org, [], 'cashier'));

    await expect(cashier.check.pay(cash(restaurant.check.id))).resolves.toMatchObject({
      status: 'closed',
    });
    await expect(cashier.check.pay(cash(bar.check.id))).rejects.toMatchObject({
      defined: true,
      code: 'NOT_IN_OUTLET',
      data: { outletId: bar.outlet.id },
    });
    await expect(owner.check.get({ id: bar.check.id })).resolves.toMatchObject({ status: 'open' });
  });

  it('lists a cashier only the checks of the outlets they work at', async () => {
    const { org, owner, propertyId, restaurant, bar } = await restaurants();

    const cashierRole = (await owner.role.list()).items.find(
      (role) => role.presetKey === 'cashier',
    );

    await owner.staff.assign({
      userId: 'cashier',
      propertyId,
      roleId: cashierRole?.id ?? '',
      outletIds: [restaurant.outlet.id],
    });

    const cashier = signedIn(memberAs(org, [], 'cashier'));

    await expect(cashier.settings.me()).resolves.toMatchObject({
      permissions: cashierRole?.permissions,
      outletIds: [restaurant.outlet.id],
    });
    await expect(owner.settings.me()).resolves.toMatchObject({ outletIds: null });
    await expect(idsOf(cashier.check.list({ propertyId, limit: 20 }))).resolves.toEqual([
      restaurant.check.id,
    ]);
    await expect(
      cashier.check.list({ propertyId, outletId: bar.outlet.id, limit: 20 }),
    ).rejects.toMatchObject({ code: 'NOT_IN_OUTLET', data: { outletId: bar.outlet.id } });
    await expect(idsOf(owner.check.list({ propertyId, limit: 20 }))).resolves.toEqual([
      bar.check.id,
      restaurant.check.id,
    ]);
  });

  it('refuses a cashier the hotel’s folios, rooms, rates and reservations', async () => {
    const { org, owner, propertyId } = await restaurants();

    const cashierRole = (await owner.role.list()).items.find(
      (role) => role.presetKey === 'cashier',
    );

    await owner.staff.assign({ userId: 'cashier', propertyId, roleId: cashierRole?.id ?? '' });

    const cashier = signedIn(memberAs(org, ALL, 'cashier'));

    await expect(cashier.folio.list({ propertyId })).rejects.toMatchObject(
      refusedFor(PERMISSIONS.folioView),
    );
    await expect(cashier.room.list({ propertyId })).rejects.toMatchObject(
      refusedFor(PERMISSIONS.view),
    );
    await expect(cashier.ratePlan.list({ propertyId })).rejects.toMatchObject(
      refusedFor(PERMISSIONS.view),
    );
    await expect(cashier.reservation.list({ propertyId })).rejects.toMatchObject(
      refusedFor(PERMISSIONS.reservationView),
    );
  });

  it('serves a cashier what the till goes by, but not the hotel’s settings', async () => {
    const { org, owner, propertyId, restaurant, bar } = await restaurants();

    const cashierRole = (await owner.role.list()).items.find(
      (role) => role.presetKey === 'cashier',
    );

    await owner.settings.update({ propertyId, paymentMethods: ['cash'], cashShifts: true });
    await owner.staff.assign({
      userId: 'cashier',
      propertyId,
      roleId: cashierRole?.id ?? '',
      outletIds: [restaurant.outlet.id],
    });

    const cashier = signedIn(memberAs(org, [], 'cashier'));

    await expect(cashier.settings.till({ propertyId })).resolves.toEqual({
      paymentMethods: ['cash'],
      cashShifts: true,
      cashCurrencies: [],
    });
    await expect(cashier.settings.get({ propertyId })).rejects.toMatchObject(
      refusedFor(PERMISSIONS.view),
    );
    await expect(cashier.member.list({ ids: ['cashier'] })).resolves.toMatchObject({
      items: [{ id: 'cashier' }],
    });

    const ask = (checkId: string) =>
      cashier.approval.request({
        requestId: crypto.randomUUID(),
        propertyId,
        reason: 'Буруу захиалга',
        action: { type: 'check.void', checkId },
      });

    await expect(ask(restaurant.check.id)).resolves.toMatchObject({ status: 'pending' });
    await expect(ask(bar.check.id)).rejects.toMatchObject({ code: 'NOT_IN_OUTLET' });
  });

  it('lets a member ask to void or discount a check only at the outlet they work at', async () => {
    const { org, owner, propertyId, restaurant, bar } = await restaurants();

    const role = await owner.role.create({
      name: 'Ахлах касс',
      permissions: [PERMISSIONS.view, ...POS, PERMISSIONS.checkDiscount],
    });

    await owner.staff.assign({
      userId: 'cashier',
      propertyId,
      roleId: role.id,
      outletIds: [restaurant.outlet.id],
    });

    const cashier = signedIn(memberAs(org, [], 'cashier'));

    const ask = (action: { type: 'check.void'; checkId: string }) =>
      cashier.approval.request({
        requestId: crypto.randomUUID(),
        propertyId,
        reason: 'Буруу захиалга',
        action,
      });

    await expect(ask({ type: 'check.void', checkId: bar.check.id })).rejects.toMatchObject({
      code: 'NOT_IN_OUTLET',
      data: { outletId: bar.outlet.id },
    });
    await expect(
      cashier.approval.request({
        requestId: crypto.randomUUID(),
        propertyId,
        reason: 'Байнгын зочин',
        action: { type: 'check.discount', checkId: bar.check.id, kind: 'percent', value: 10 },
      }),
    ).rejects.toMatchObject({ code: 'NOT_IN_OUTLET', data: { outletId: bar.outlet.id } });
    await expect(ask({ type: 'check.void', checkId: restaurant.check.id })).resolves.toMatchObject({
      status: 'pending',
    });
  });

  it('sums up and lists table bookings for a cashier only at the outlets they work at', async () => {
    const { org, owner, propertyId, restaurant, bar } = await restaurants();

    const cashierRole = (await owner.role.list()).items.find(
      (role) => role.presetKey === 'cashier',
    );

    await inOrder([restaurant.outlet.id, bar.outlet.id], async (outletId) => {
      const [table] = await owner.outlet.addTables({ outletId, names: ['1'] });

      await owner.tableBooking.create({
        hallId: table?.hallId ?? '',
        tableIds: [table?.id ?? ''],
        startsAt: at(18),
        endsAt: at(20),
        guestName: 'Bat',
        guestPhone: '99112233',
        partySize: 2,
      });
    });
    await owner.staff.assign({
      userId: 'cashier',
      propertyId,
      roleId: cashierRole?.id ?? '',
      outletIds: [restaurant.outlet.id],
    });

    const cashier = signedIn(memberAs(org, [], 'cashier'));

    const bookings = (client: typeof cashier) =>
      client.tableBooking
        .list({ propertyId, from: at(12), to: at(23) })
        .then((items) => items.map((booking) => booking.outletId));

    await expect(bookings(cashier)).resolves.toEqual([restaurant.outlet.id]);
    await expect(bookings(owner)).resolves.toHaveLength(2);
    await expect(cashier.check.summary({ propertyId })).resolves.toMatchObject({
      openChecks: 1,
      openTotal: 10_000_00,
    });
    await expect(owner.check.summary({ propertyId })).resolves.toMatchObject({
      openChecks: 2,
      openTotal: 20_000_00,
    });
  });

  it('reports only the outlets a member works at', async () => {
    const { org, owner, propertyId, restaurant, bar } = await restaurants();

    await owner.check.pay(cash(restaurant.check.id));
    await owner.check.pay(cash(bar.check.id));

    const reporter = await owner.role.create({
      name: 'Reporter',
      permissions: ['pms.report.view', 'pms.check.view'],
    });

    await owner.staff.assign({
      userId: 'cashier',
      propertyId,
      roleId: reporter.id,
      outletIds: [restaurant.outlet.id],
    });

    const manager = signedIn(memberAs(org, [], 'cashier'));
    const today = new Date().toISOString().slice(0, 10);
    const period = { propertyId, from: today, to: today };

    const soldAt = async (client: typeof manager) =>
      (await client.report.restaurant(period)).byOutlet.map(({ outletId }) => outletId);

    await expect(soldAt(manager)).resolves.toEqual([restaurant.outlet.id]);
    await expect(soldAt(owner)).resolves.toHaveLength(2);
    await expect(manager.check.summary({ propertyId })).resolves.toMatchObject({
      sales: 10_000_00,
    });
    await expect(manager.report.restaurantItems(period)).resolves.toMatchObject({
      items: [{ quantity: 1 }],
    });
    await expect(
      manager.report.restaurant({ ...period, outletId: bar.outlet.id }),
    ).rejects.toMatchObject({ code: 'NOT_IN_OUTLET' });
  });

  it('lets an owner pay at every outlet', async () => {
    const { owner, restaurant, bar } = await restaurants();

    await expect(owner.check.pay(cash(restaurant.check.id))).resolves.toMatchObject({
      status: 'closed',
    });
    await expect(owner.check.pay(cash(bar.check.id))).resolves.toMatchObject({
      status: 'closed',
    });
  });

  it('limits an agent acting for a member to what both its key and their PMS role allow', async () => {
    const { org, bar, restaurant } = await restaurants();

    const key = (permissions: string[], userId = 'script') =>
      signedIn({ ...memberAs(org, permissions, userId), agentKeyId: 'key-1' });

    await givePmsRole(org, 'script', POS);

    await expect(
      key(['pms.check.view', 'pms.check.work']).check.pay(cash(restaurant.check.id)),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED', data: { permission: 'pms.check.pay' } });
    await expect(key(POS).check.pay(cash(bar.check.id))).resolves.toMatchObject({
      status: 'closed',
    });

    await givePmsRole(org, 'script', ['pms.check.view', 'pms.check.work']);

    await expect(key(POS).check.pay(cash(restaurant.check.id))).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: 'pms.check.pay' },
    });

    // Acting for core's owner, or as the organisation's key, the key's token is what counts.
    addMember(org, 'boss', 'owner');

    await expect(key(POS, 'boss').check.pay(cash(restaurant.check.id))).resolves.toMatchObject({
      status: 'closed',
    });
  });

  it('keeps an organisation’s API key, which acts for no member, to its token', async () => {
    const { org, restaurant } = await restaurants();
    const orgKey = signedIn(memberAs(org, [...POS, 'pms.property.all'], 'key-maker', 'api_key'));

    await expect(orgKey.check.pay(cash(restaurant.check.id))).resolves.toMatchObject({
      status: 'closed',
    });
  });
});
