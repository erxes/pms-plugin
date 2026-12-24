import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { inOrder } from '#/lib/sequence.ts';
import { memberAs } from '#/test/helpers.ts';
import { cash, restaurants, signedIn } from '#/test/restaurants.ts';

const POS = ['pms.check.view', 'pms.check.work', 'pms.check.pay'];

/** An hour on 15 January 2030 at the test hotel, which keeps UTC. */
const at = (hour: number) => new Date(Date.UTC(2030, 0, 15, hour));

const idsOf = async (list: Promise<{ items: { id: string }[] }>) =>
  (await list).items.map(({ id }) => id);

describe('PMS limits a member to the outlets they work at', () => {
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

  it('lets a member work table bookings only at the outlets they work at', async () => {
    const { org, owner, propertyId, restaurant, bar } = await restaurants();

    const placeAt = async (outletId: string) => {
      const [table] = await owner.outlet.addTables({ outletId, names: ['1'] });

      return { hallId: table?.hallId ?? '', tableIds: [table?.id ?? ''] };
    };

    const booking = {
      startsAt: at(18),
      endsAt: at(20),
      guestName: 'Bat',
      guestPhone: '99112233',
      partySize: 2,
    };

    const inside = await placeAt(restaurant.outlet.id);
    const outside = await placeAt(bar.outlet.id);
    const theirs = await owner.tableBooking.create({ ...outside, ...booking });

    const role = await owner.role.create({
      name: 'Hall manager',
      permissions: [PERMISSIONS.view, PERMISSIONS.tableBookingView, PERMISSIONS.tableBookingManage],
    });

    await owner.staff.assign({
      userId: 'cashier',
      propertyId,
      roleId: role.id,
      outletIds: [restaurant.outlet.id],
    });

    const manager = signedIn(memberAs(org, [], 'cashier'));
    const refused = { code: 'NOT_IN_OUTLET', data: { outletId: bar.outlet.id } };

    await expect(manager.tableBooking.get({ id: theirs.id })).rejects.toMatchObject(refused);
    await expect(
      manager.tableBooking.create({ ...outside, ...booking, startsAt: at(10), endsAt: at(11) }),
    ).rejects.toMatchObject(refused);
    await expect(
      manager.tableBooking.update({ id: theirs.id, partySize: 3 }),
    ).rejects.toMatchObject(refused);
    await expect(
      manager.tableBooking.setStatus({ id: theirs.id, status: 'seated' }),
    ).rejects.toMatchObject(refused);
    await expect(
      manager.tableBooking.free({
        outletId: bar.outlet.id,
        startsAt: at(18),
        partySize: 2,
      }),
    ).rejects.toMatchObject(refused);

    const own = await manager.tableBooking.create({ ...inside, ...booking });

    await expect(manager.tableBooking.update({ id: own.id, ...outside })).rejects.toMatchObject(
      refused,
    );
    await expect(manager.tableBooking.update({ id: own.id, partySize: 4 })).resolves.toMatchObject({
      partySize: 4,
      outletId: restaurant.outlet.id,
    });
    await expect(owner.tableBooking.get({ id: theirs.id })).resolves.toMatchObject({
      status: 'booked',
      checkId: null,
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
});
