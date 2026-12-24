import { PluginJobDelivery } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { createRouterClient } from '@orpc/server';
import { describe, expect, it, vi } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { router } from '#/router.ts';
import { coreInvoice, issueReceipt, payInvoice } from '#/test/fake-payments.ts';
import { addMember } from '#/test/fake-team.ts';
import { ALL, clientAs, guest, hotel, memberAs, newOrg, stayOf } from '#/test/helpers.ts';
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

serveApi();

const refusedFor = (permission: string) => ({
  defined: true,
  code: 'NOT_ALLOWED',
  data: { permission },
});

/**
 * A hotel with a restaurant and a bar, each with a billed check, a stay with a folio, and a
 * cashier PMS limits to the restaurant.
 */
const till = async () => {
  const org = newOrg();
  const owner = clientAs(org, ALL, `owner-${org}`, 'owner');
  const place = await hotel(owner);
  const propertyId = place.property.id;

  await owner.property.setPayments({ propertyId, gatewayIds: ['qpay-1'], ebarimtId: 'ebarimt-1' });

  const billed = async (name: string) => {
    const outlet = await owner.outlet.create({ propertyId, name });

    const soup = await owner.outlet.addItem({
      outletId: outlet.id,
      name: 'Soup',
      price: 10_000_00,
    });

    const { id } = await owner.check.open({ outletId: outlet.id });

    await owner.check.addLine({ checkId: id, itemId: soup.id });

    const { due } = await owner.check.get({ id });
    const { folioId } = await owner.check.bill({ id, expectedDue: due });

    return { outletId: outlet.id, checkId: id, folioId: folioId ?? '', due };
  };

  const restaurant = await billed('Restaurant');
  const bar = await billed('Bar');

  const reservation = await owner.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await owner.stay.checkIn({ reservationId: reservation.id });

  const { folio: stay } = await owner.reservation.get({ id: reservation.id });
  const roles = (await owner.role.list()).items;

  const member = async (userId: string, roleId: string, outletIds?: string[]) => {
    addMember(org, userId);
    await owner.staff.assign({ userId, propertyId, roleId, outletIds });

    return createRouterClient(router, { context: { member: memberAs(org, [], userId) } });
  };

  const cashier = await member(
    'cashier',
    roles.find((role) => role.presetKey === 'cashier')?.id ?? '',
    [restaurant.outletId],
  );

  return { org, owner, propertyId, restaurant, bar, stay, cashier, member };
};

type Till = Awaited<ReturnType<typeof till>>;

/** Every call the till's QR payment and receipt make on a folio and one of its payments. */
const callsOn = (client: Till['cashier'], folioId: string, paymentId: string) => ({
  // What takes `pms.payment.manage` elsewhere.
  manage: [
    () => client.payment.request({ folioId }),
    () => client.payment.refresh({ paymentId }),
    () => client.payment.cancel({ paymentId }),
    () => client.receipt.issue({ paymentId }),
    () => client.receipt.resend({ paymentId }),
  ],
  // What takes `pms.folio.view` elsewhere.
  view: [
    () => client.folio.get({ id: folioId }),
    () => client.receipt.list({ folioId }),
    () => client.receipt.states({ folioId }),
    () => client.receipt.issuer({ folioId }),
    () => client.receipt.print({ folioId, id: 'any' }),
  ],
});

describe('a cashier finishes a check’s sale alone', () => {
  it('takes a QR payment and reads and prints its receipt', async () => {
    const { org, owner, propertyId, restaurant, cashier } = await till();
    const { folioId, due } = restaurant;

    await expect(cashier.payment.gateways({ propertyId })).resolves.toContainEqual(
      expect.objectContaining({ id: 'qpay-1', offered: true }),
    );

    const asked = await cashier.payment.request({ folioId, amount: due });

    expect(asked).toMatchObject({ folioId, amount: due, status: 'pending' });
    await expect(cashier.payment.refresh({ paymentId: asked.id })).resolves.toMatchObject({
      status: 'pending',
    });

    payInvoice(org, asked.invoiceId ?? '');

    await expect(cashier.payment.refresh({ paymentId: asked.id })).resolves.toMatchObject({
      status: 'paid',
    });

    const receipt = issueReceipt(org, asked.invoiceId ?? '');

    await expect(cashier.receipt.issuer({ folioId })).resolves.toHaveProperty('issues');
    await expect(cashier.receipt.list({ folioId })).resolves.toMatchObject([
      { id: receipt.id, status: 'success' },
    ]);
    await expect(cashier.receipt.print({ folioId, id: receipt.id })).resolves.toHaveProperty(
      'html',
      expect.stringContaining('BILL-'),
    );
    await expect(cashier.folio.get({ id: folioId })).resolves.toMatchObject({
      payments: [{ id: asked.id, status: 'paid' }],
    });
    await expect(owner.folio.get({ id: folioId })).resolves.toMatchObject({ status: 'closed' });
  });

  it('issues the receipt of a cash payment and asks for a failed one again', async () => {
    const { org, restaurant, cashier } = await till();
    const { checkId, folioId, due } = restaurant;

    const { paymentIds } = await cashier.check.pay({
      id: checkId,
      payments: [{ method: 'cash', amount: due }],
      idempotencyKey: `pay-${checkId}`,
      expectedDue: due,
    });

    const paymentId = paymentIds[0] ?? '';

    await runQueuedJobs(org);
    await expect(cashier.receipt.issue({ paymentId })).resolves.toMatchObject({ id: paymentId });
    await expect(cashier.receipt.resend({ paymentId })).resolves.toMatchObject({ ok: true });
    await expect(cashier.receipt.states({ folioId })).resolves.toMatchObject({
      payments: [{ id: paymentId }],
    });
  });

  it('cancels a QR payment the guest will not pay, and keeps one they just paid', async () => {
    const { org, restaurant, cashier } = await till();
    const { folioId } = restaurant;
    const dropped = await cashier.payment.request({ folioId });

    await expect(cashier.payment.cancel({ paymentId: dropped.id })).resolves.toMatchObject({
      id: dropped.id,
      status: 'cancelled',
    });
    expect(coreInvoice(org, dropped.invoiceId ?? '')).toMatchObject({ cancelled: true });

    await expect(cashier.payment.cancel({ paymentId: dropped.id })).resolves.toMatchObject({
      status: 'cancelled',
    });

    const paid = await cashier.payment.request({ folioId });

    payInvoice(org, paid.invoiceId ?? '');

    await expect(cashier.payment.cancel({ paymentId: paid.id })).resolves.toMatchObject({
      id: paid.id,
      status: 'paid',
    });
  });
});

it('takes the whole bill in cash after a QR payment was cancelled', async () => {
  const { restaurant, cashier } = await till();
  const { checkId, folioId, due } = restaurant;
  const dropped = await cashier.payment.request({ folioId });

  await cashier.payment.cancel({ paymentId: dropped.id });
  await cashier.check.pay({
    id: checkId,
    payments: [{ method: 'cash', amount: due }],
    idempotencyKey: `pay-${checkId}`,
    expectedDue: due,
  });

  const folio = await cashier.folio.get({ id: folioId });

  expect(folio.status).toBe('closed');
  expect(folio.payments.filter(({ status }) => status === 'paid')).toMatchObject([
    { method: 'cash', amount: due },
  ]);
});

describe('what a cashier’s right to take payment does not open', () => {
  it('refuses the check of an outlet they do not work at', async () => {
    const { owner, bar, cashier } = await till();
    const { id } = await owner.payment.request({ folioId: bar.folioId });
    const { manage, view } = callsOn(cashier, bar.folioId, id);

    for (const call of [...manage, ...view]) {
      await expect(call()).rejects.toMatchObject({
        defined: true,
        code: 'NOT_IN_OUTLET',
        data: { outletId: bar.outletId },
      });
    }

    await expect(owner.payment.refresh({ paymentId: id })).resolves.toMatchObject({
      status: 'pending',
    });
  });

  it('refuses a reservation’s folio, even one a check was charged to', async () => {
    const { owner, restaurant, stay, cashier } = await till();
    const menu = await owner.outlet.items({ outletId: restaurant.outletId });
    const { id: checkId } = await owner.check.open({ outletId: restaurant.outletId });

    await owner.check.addLine({ checkId, itemId: menu[0]?.id ?? '' });
    await owner.check.chargeToRoom({ id: checkId, reservationId: stay.reservationId ?? '' });

    const { id } = await owner.payment.request({ folioId: stay.id });
    const { manage, view } = callsOn(cashier, stay.id, id);

    for (const call of manage) {
      await expect(call()).rejects.toMatchObject(refusedFor(PERMISSIONS.paymentManage));
    }

    for (const call of view) {
      await expect(call()).rejects.toMatchObject(refusedFor(PERMISSIONS.folioView));
    }
  });

  it('refuses a refund of the check’s own payment', async () => {
    const { org, restaurant, cashier } = await till();
    const { id, invoiceId } = await cashier.payment.request({ folioId: restaurant.folioId });

    payInvoice(org, invoiceId ?? '');
    await cashier.payment.refresh({ paymentId: id });

    await expect(
      cashier.payment.refund({ paymentId: id, reason: 'Changed their mind' }),
    ).rejects.toMatchObject(refusedFor(PERMISSIONS.paymentManage));
  });

  it('refuses a member who may work checks but not take payment', async () => {
    const { owner, propertyId, restaurant, member } = await till();

    const waiterRole = await owner.role.create({
      name: 'Waiter',
      permissions: [PERMISSIONS.checkView, PERMISSIONS.checkWork],
    });

    const waiter = await member('waiter', waiterRole.id, [restaurant.outletId]);
    const { id } = await owner.payment.request({ folioId: restaurant.folioId });
    const { manage, view } = callsOn(waiter, restaurant.folioId, id);

    for (const call of manage) {
      await expect(call()).rejects.toMatchObject(refusedFor(PERMISSIONS.paymentManage));
    }

    for (const call of view) {
      await expect(call()).rejects.toMatchObject(refusedFor(PERMISSIONS.folioView));
    }

    await expect(waiter.payment.gateways({ propertyId })).rejects.toMatchObject(
      refusedFor(PERMISSIONS.view),
    );
  });
});
