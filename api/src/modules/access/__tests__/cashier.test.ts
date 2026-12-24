import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addMember } from '#/test/fake-team.ts';
import { ALL, givePmsRole, memberAs } from '#/test/helpers.ts';
import { cash, restaurants, signedIn } from '#/test/restaurants.ts';

const POS = ['pms.check.view', 'pms.check.work', 'pms.check.pay'];

const refusedFor = (permission: string) => ({ code: 'NOT_ALLOWED', data: { permission } });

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

  it('lets a key made before check.pay pay checks by the two rights that did, but no member', async () => {
    const { org, restaurant, bar } = await restaurants();
    const old = [PERMISSIONS.checkView, PERMISSIONS.checkWork, PERMISSIONS.paymentManage];

    const orgKey = (permissions: string[]) =>
      signedIn(memberAs(org, [...permissions, PERMISSIONS.propertyAll], 'key-maker', 'api_key'));

    await expect(orgKey(old).check.pay(cash(restaurant.check.id))).resolves.toMatchObject({
      status: 'closed',
    });
    await expect(
      orgKey([PERMISSIONS.checkWork]).check.pay(cash(bar.check.id)),
    ).rejects.toMatchObject(refusedFor(PERMISSIONS.checkPay));

    await givePmsRole(org, 'waiter', old);

    await expect(
      signedIn(memberAs(org, old, 'waiter')).check.pay(cash(bar.check.id)),
    ).rejects.toMatchObject(refusedFor(PERMISSIONS.checkPay));
    await expect(
      signedIn({ ...memberAs(org, old, 'waiter', 'api_key'), agentKeyId: 'key-1' }).check.pay(
        cash(bar.check.id),
      ),
    ).rejects.toMatchObject(refusedFor(PERMISSIONS.checkPay));
  });

  it('keeps an organisation’s API key, which acts for no member, to its token', async () => {
    const { org, restaurant } = await restaurants();
    const orgKey = signedIn(memberAs(org, [...POS, 'pms.property.all'], 'key-maker', 'api_key'));

    await expect(orgKey.check.pay(cash(restaurant.check.id))).resolves.toMatchObject({
      status: 'closed',
    });
  });
});
