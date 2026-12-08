import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vite-plus/test';
import { payInvoice } from '#/test/fake-payments.ts';
import { setup } from '#/test/folio.ts';
import { clientAs, daysFromNow } from '#/test/helpers.ts';

describe('cash received and returned at reception', () => {
  it('starts with the counted cash, remembers pre-opening retries and records every later partial payout once', async () => {
    const { client, org, place, folio } = await setup();
    const propertyId = place.property.id;
    const cashier = clientAs(org, ['pms.payment.manage'], 'colleague');

    const receipt = {
      folioId: folio.id,
      method: 'cash' as const,
      amount: 200,
      idempotencyKey: randomUUID(),
    };

    const cash = await cashier.payment.record(receipt);

    const refund = {
      paymentId: cash.id,
      amount: 20,
      reason: 'Overpaid',
      idempotencyKey: randomUUID(),
    };

    await cashier.payment.refundRecorded(refund);
    expect(await client.drawer.current({ propertyId })).toMatchObject({
      shift: null,
      movements: [],
    });

    const { id: shiftId } = await client.drawer.open({
      propertyId,
      requestId: randomUUID(),
      amount: 100,
    });

    await cashier.payment.record(receipt);
    expect(await cashier.payment.refundRecorded(refund)).toMatchObject({ refundedAmount: 20 });
    await client.drawer.submit({ propertyId, shiftId, revision: 0, amount: 100 });

    const partial = { ...refund, idempotencyKey: randomUUID() };
    await Promise.all([
      cashier.payment.refundRecorded(partial),
      cashier.payment.refundRecorded(partial),
    ]);
    await expect(cashier.payment.refundRecorded({ ...partial, amount: 10 })).rejects.toMatchObject({
      code: 'TAKEN',
    });
    expect(
      await cashier.payment.refundRecorded({ ...refund, idempotencyKey: randomUUID() }),
    ).toMatchObject({ refundedAmount: 60 });

    const pending = await client.drawer.current({ propertyId });
    expect(pending.shift).toMatchObject({ balance: 60, revision: 3, countedCash: 100 });
    expect(pending.movements).toHaveLength(2);
    expect(pending.movements[0]?.id).not.toBe(pending.movements[1]?.id);

    for (const movement of pending.movements) {
      expect(movement.createdAt).toBeInstanceOf(Date);
      expect(movement).toMatchObject({
        shiftId,
        phase: 'handover',
        kind: 'refund',
        amount: -20,
        actorId: 'colleague',
        reason: 'Overpaid',
        paymentId: cash.id,
        afterCount: false,
      });
    }
  });

  it('separates the restaurant till from the desk and counts a room charge when paid in cash there', async () => {
    const { client, place, folio } = await setup();
    const propertyId = place.property.id;
    const { id: outletId } = await client.outlet.create({ propertyId, name: 'Restaurant' });
    const { id: itemId } = await client.outlet.addItem({ outletId, name: 'Lunch', price: 500 });
    const check = await client.check.open({ outletId });

    await client.check.addLine({ checkId: check.id, itemId });
    await client.drawer.open({ propertyId, amount: 100, requestId: randomUUID() });

    const till = await client.check.pay({
      id: check.id,
      payments: [{ method: 'cash', amount: 200 }],
      idempotencyKey: randomUUID(),
    });

    const refund = {
      paymentId: till.paymentIds[0] ?? '',
      amount: 30,
      reason: 'Guest returned lunch',
    };

    await client.payment.refundRecorded({ ...refund, cashAt: 'restaurant' });
    expect((await client.drawer.current({ propertyId })).shift).toMatchObject({
      balance: 100,
      revision: 0,
    });
    await client.payment.refundRecorded({ ...refund, cashAt: 'reception' });
    const room = await client.check.open({ outletId });

    await client.check.addLine({ checkId: room.id, itemId });
    await client.check.chargeToRoom({ id: room.id, reservationId: folio.reservationId ?? '' });
    expect((await client.drawer.current({ propertyId })).shift).toMatchObject({
      balance: 70,
      revision: 1,
    });

    const receipt = {
      folioId: folio.id,
      method: 'cash' as const,
      amount: 500,
      idempotencyKey: randomUUID(),
    };

    await client.payment.record(receipt);
    await client.payment.record(receipt);
    expect((await client.drawer.current({ propertyId })).shift).toMatchObject({
      balance: 570,
      revision: 2,
    });
  });

  it('leaves card, bank, gateway and imported cash outside the drawer', async () => {
    const { client, org, place, folio } = await setup();
    const propertyId = place.property.id;
    await client.drawer.open({ propertyId, amount: 50, requestId: randomUUID() });

    for (const method of ['card', 'bank_transfer', 'other'] as const) {
      const payment = await client.payment.record({ folioId: folio.id, method, amount: 90 });
      await client.payment.refundRecorded({
        paymentId: payment.id,
        amount: 10,
        reason: 'Reversed',
      });
    }

    const invoice = await client.payment.request({ folioId: folio.id, amount: 100 });
    payInvoice(org, invoice.invoiceId ?? '');
    await client.payment.refresh({ paymentId: invoice.id });
    await client.payment.refund({
      paymentId: invoice.id,
      amount: 10,
      reason: 'Reversed',
      manual: true,
    });
    await client.reservation.import({
      propertyId,
      roomTypeId: place.roomType.id,
      ratePlanId: place.plan.id,
      externalReference: 'yesterday-cash',
      checkIn: daysFromNow(-3),
      checkOut: daysFromNow(-2),
      status: 'cancelled',
      createdAt: daysFromNow(-4),
      totalAmount: 500,
      payments: [{ method: 'cash', amount: 500, paidAt: daysFromNow(-4), externalId: 'till-1' }],
    });

    expect((await client.drawer.current({ propertyId })).shift).toMatchObject({
      balance: 50,
      revision: 0,
    });
  });

  it('uses the till that took the cash when a restaurant and reception both settle a billed check', async () => {
    const { client, place } = await setup();
    const propertyId = place.property.id;
    const { id: outletId } = await client.outlet.create({ propertyId, name: 'Bar' });
    const { id: itemId } = await client.outlet.addItem({ outletId, name: 'Meal', price: 500 });
    const { id } = await client.check.open({ outletId });

    await client.check.addLine({ checkId: id, itemId });
    await client.drawer.open({ propertyId, amount: 50, requestId: randomUUID() });

    const check = await client.check.bill({ id });
    const cash = { folioId: check.folioId ?? '', method: 'cash' as const, amount: 100 };

    await client.payment.record({ ...cash, cashAt: 'restaurant' });
    expect((await client.drawer.current({ propertyId })).shift).toMatchObject({
      balance: 50,
      revision: 0,
    });
    await client.payment.record(cash);
    expect((await client.drawer.current({ propertyId })).shift).toMatchObject({
      balance: 150,
      revision: 1,
    });
  });
});
