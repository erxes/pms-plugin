import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { payInvoice } from '#/test/fake-payments.ts';
import { clientAs, guest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

const DESK = [PERMISSIONS.view, PERMISSIONS.shiftWork, PERMISSIONS.paymentManage];

/** A guest in house for two nights, cash shifts on, and Anna at the front desk asking for QPay. */
const asked = async () => {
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

  await owner.settings.update({ propertyId, cashShifts: true });
  const drawer = await owner.drawer.add({ propertyId, name: 'Front desk' });
  const anna = clientAs(org, DESK, 'anna');
  const shift = await anna.shift.open({ propertyId, drawerId: drawer.id, counted: 0 });
  const payment = await anna.payment.request({ folioId: folio.id });

  return { org, owner, anna, shift, payment };
};

describe('gateway payments on the shift', () => {
  it('count on the open shift of the member who asked for them once paid', async () => {
    const { org, anna, shift, payment } = await asked();

    payInvoice(org, payment.invoiceId ?? '');
    await anna.payment.refresh({ paymentId: payment.id });

    expect(await anna.shift.get({ id: shift.id })).toMatchObject({
      expectedCash: 0,
      totals: [{ method: 'invoice', currency: null, amount: 2 * NIGHT }],
      movements: [{ kind: 'payment', paymentId: payment.id, amount: 2 * NIGHT }],
    });
  });

  it('change no shift when paid after the asking member closed theirs', async () => {
    const { org, anna, shift, payment } = await asked();

    await anna.shift.close({ shiftId: shift.id, counted: 0, leftInDrawer: 0 });
    payInvoice(org, payment.invoiceId ?? '');
    await anna.payment.refresh({ paymentId: payment.id });

    expect((await anna.shift.get({ id: shift.id })).totals).toEqual([]);
  });

  it('take a refund off the shift of the member who refunds', async () => {
    const { org, anna, shift, payment } = await asked();

    payInvoice(org, payment.invoiceId ?? '');
    await anna.payment.refresh({ paymentId: payment.id });
    await anna.payment.refund({ paymentId: payment.id, amount: NIGHT, reason: 'Left early' });

    expect((await anna.shift.get({ id: shift.id })).totals).toEqual([
      { method: 'invoice', currency: null, amount: NIGHT },
    ]);
  });

  it('count once when core reports the same payment twice', async () => {
    const { org, anna, shift, payment } = await asked();

    payInvoice(org, payment.invoiceId ?? '');
    await anna.payment.refresh({ paymentId: payment.id });
    await anna.payment.refresh({ paymentId: payment.id });

    expect((await anna.shift.get({ id: shift.id })).movements).toHaveLength(1);
  });
});
