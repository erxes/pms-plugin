import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

/** A guest in house with an open folio, cash shifts on and two front desk drawers. */
const inHouse = async ({ shifts = true } = {}) => {
  const org = newOrg();
  const owner = clientAs(org);
  const place = await hotel(owner);
  const propertyId = place.property.id;

  const reservation = await owner.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await owner.stay.checkIn({ reservationId: reservation.id });
  const { folio } = await owner.reservation.get({ id: reservation.id });

  await owner.settings.update({ propertyId, cashShifts: shifts });
  const front = await owner.drawer.add({ propertyId, name: 'Front desk' });
  const back = await owner.drawer.add({ propertyId, name: 'Back office' });

  const takeShift = (client = owner, drawerId = front.id, counted = 0) =>
    client.shift.open({ propertyId, drawerId, counted, reason: counted ? 'Float' : undefined });

  return { org, owner, propertyId, folioId: folio.id, reservation, back, takeShift };
};

const DESK = [PERMISSIONS.view, PERMISSIONS.shiftWork, PERMISSIONS.paymentManage];

describe('desk money on the shift', () => {
  it('needs no shift while the property does not use shifts', async () => {
    const { owner, folioId } = await inHouse({ shifts: false });

    await expect(
      owner.payment.record({ folioId, method: 'cash', amount: 10_000_00 }),
    ).resolves.toMatchObject({ status: 'paid' });
  });

  it('refuses a desk payment from a member who holds no shift', async () => {
    const { owner, folioId } = await inHouse();

    await expect(
      owner.payment.record({ folioId, method: 'cash', amount: 10_000_00 }),
    ).rejects.toMatchObject({ code: 'NO_SHIFT' });
  });

  it('counts cash into the drawer and card only in the card total', async () => {
    const { owner, folioId, takeShift, propertyId } = await inHouse();

    await takeShift();
    await owner.payment.record({ folioId, method: 'cash', amount: 100_000_00 });
    await owner.payment.record({ folioId, method: 'card', amount: 50_000_00 });

    expect(await owner.shift.current({ propertyId })).toMatchObject({
      expectedCash: 100_000_00,
      totals: [
        { method: 'card', currency: null, amount: 50_000_00 },
        { method: 'cash', currency: null, amount: 100_000_00 },
      ],
    });
  });

  it('takes a card payment refunded in cash out of the drawer', async () => {
    const { owner, folioId, takeShift, propertyId } = await inHouse();

    await takeShift(owner, undefined, 50_000_00);
    const card = await owner.payment.record({ folioId, method: 'card', amount: 100_000_00 });

    await owner.payment.refundRecorded({
      paymentId: card.id,
      amount: 30_000_00,
      reason: 'Paid twice',
      method: 'cash',
    });

    expect(await owner.shift.current({ propertyId })).toMatchObject({
      expectedCash: 20_000_00,
      totals: [
        { method: 'card', currency: null, amount: 100_000_00 },
        { method: 'cash', currency: null, amount: -30_000_00 },
      ],
    });
  });

  it('puts a refund on the shift of the member who hands it back', async () => {
    const { org, owner, folioId, takeShift, back, propertyId } = await inHouse();
    const bold = clientAs(org, DESK, 'bold');

    await takeShift();
    await takeShift(bold, back.id);
    const cash = await owner.payment.record({ folioId, method: 'cash', amount: 100_000_00 });

    await bold.payment.refundRecorded({ paymentId: cash.id, amount: 20_000_00, reason: 'Change' });

    expect((await owner.shift.current({ propertyId }))?.expectedCash).toBe(100_000_00);
    expect(await bold.shift.current({ propertyId })).toMatchObject({
      expectedCash: -20_000_00,
      totals: [{ method: 'cash', currency: null, amount: -20_000_00 }],
    });
  });

  it('reverses a removed payment on its shift while that shift is open', async () => {
    const { owner, folioId, takeShift, propertyId } = await inHouse();

    await takeShift();
    const cash = await owner.payment.record({ folioId, method: 'cash', amount: 40_000_00 });

    await owner.payment.cancelRecorded({ paymentId: cash.id, reason: 'Wrong folio' });

    expect((await owner.shift.current({ propertyId }))?.expectedCash).toBe(0);
  });

  it('reverses a payment removed after its shift closed on the remover’s shift', async () => {
    const { owner, folioId, takeShift, propertyId } = await inHouse();

    const first = await takeShift();
    const cash = await owner.payment.record({ folioId, method: 'cash', amount: 40_000_00 });

    await owner.shift.close({ shiftId: first.id, counted: 40_000_00, leftInDrawer: 0 });
    const second = await takeShift();

    await owner.payment.cancelRecorded({ paymentId: cash.id, reason: 'Wrong folio' });

    expect((await owner.shift.get({ id: first.id })).totals).toEqual([
      { method: 'cash', currency: null, amount: 40_000_00 },
    ]);
    expect(await owner.shift.get({ id: second.id })).toMatchObject({
      expectedCash: -40_000_00,
      movements: [{ kind: 'removal', paymentId: cash.id, amount: -40_000_00 }],
    });
    expect(await owner.shift.current({ propertyId })).toMatchObject({ id: second.id });
  });

  it('settles a restaurant check only on a shift, with every split payment on it', async () => {
    const { owner, takeShift, propertyId } = await inHouse();
    const outlet = await owner.outlet.create({ propertyId, name: 'Restaurant' });

    const soup = await owner.outlet.addItem({
      outletId: outlet.id,
      name: 'Soup',
      price: 10_000_00,
    });

    const check = await owner.check.open({ outletId: outlet.id });

    await owner.check.addLine({ checkId: check.id, itemId: soup.id });

    const pay = {
      id: check.id,
      payments: [
        { method: 'cash' as const, amount: 6_000_00 },
        { method: 'card' as const, amount: 4_000_00 },
      ],
      idempotencyKey: 'split-key-1',
    };

    await expect(owner.check.pay(pay)).rejects.toMatchObject({ code: 'NO_SHIFT' });
    expect(await owner.check.get({ id: check.id })).toMatchObject({ status: 'open' });

    await takeShift();
    await owner.check.pay(pay);

    expect((await owner.shift.current({ propertyId }))?.totals).toEqual([
      { method: 'card', currency: null, amount: 4_000_00 },
      { method: 'cash', currency: null, amount: 6_000_00 },
    ]);
  });

  it('links each payment on the shift to its folio', async () => {
    const { owner, folioId, takeShift } = await inHouse();
    const shift = await takeShift();
    const paid = await owner.payment.record({ folioId, method: 'cash', amount: 20_000_00 });

    const { movements } = await owner.shift.get({ id: shift.id });

    expect(movements).toEqual([
      expect.objectContaining({ kind: 'payment', paymentId: paid.id, folioId }),
    ]);
  });

  it('matches bank transfers without a shift', async () => {
    const { owner, folioId, propertyId, reservation } = await inHouse();
    const account = { bankCode: '050000', accountNumber: '5012345678' };

    await owner.property.setBankTransfer({ propertyId, on: true, recipient: 'Hotel', ...account });
    const folio = await owner.folio.get({ id: folioId });

    await owner.payment.reconcileBankTransfers({
      propertyId,
      currency: 'MNT',
      ...account,
      lines: [
        {
          id: 'bank-1',
          amount: folio.totals.balance,
          date: new Date().toISOString(),
          description: `Room ${reservation.number}`,
        },
      ],
    });

    expect((await owner.folio.get({ id: folioId })).payments).toMatchObject([
      { method: 'bank_transfer', status: 'paid' },
    ]);
  });
});

it('debits the approving cashier’s drawer for an approved refund', async () => {
  const { org, owner, folioId, takeShift, back, propertyId } = await inHouse();
  const manager = clientAs(org, [...DESK, PERMISSIONS.approvalDecide], 'manager');
  await takeShift();
  await takeShift(manager, back.id);
  const cash = await owner.payment.record({ folioId, method: 'cash', amount: 100000 });
  await owner.settings.update({ propertyId, approvalLimit: 1000 });

  const { id } = await owner.approval.request({
    requestId: crypto.randomUUID(),
    propertyId,
    reason: 'Overpayment',
    action: { type: 'payment.refund', paymentId: cash.id, amount: 20000 },
  });

  await manager.approval.approve({ id });
  expect((await owner.shift.current({ propertyId }))?.expectedCash).toBe(100000);
  expect((await manager.shift.current({ propertyId }))?.expectedCash).toBe(-20000);
});
