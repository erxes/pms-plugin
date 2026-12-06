import { type AnyProcedure, call } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { router } from '#/router.ts';
import { estate } from '#/test/estate.ts';
import { issueReceipt } from '#/test/fake-payments.ts';
import { type Client, guest, type Hotel, memberAs, NIGHT, stayOf } from '#/test/helpers.ts';

const refused = (propertyId: string | null) => ({
  defined: true,
  code: 'PROPERTY_ACCESS',
  data: { propertyId },
});

/** A checked-in stay in the place's room: its folio's id. */
const folioIn = async (client: Client, place: Hotel, room = 0) => {
  const booked = await client.reservation.create({
    ...stayOf(place, 0, 1),
    roomId: place.rooms[room]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: booked.id });

  const { folio } = await client.reservation.get({ id: booked.id });

  return folio?.id ?? '';
};

describe('folios scoped to a property', () => {
  it('folio.transfer to a Property B folio is refused', async () => {
    const { owner, a, b } = await estate();
    const fromA = await folioIn(owner, a);
    const toB = await folioIn(owner, b);

    const item = await owner.folio.addCharge({
      folioId: fromA,
      kind: 'fee',
      description: 'Minibar',
      unitPrice: 500,
    });

    await expect(owner.folio.transfer({ itemId: item.id, toFolioId: toB })).rejects.toMatchObject({
      code: 'WRONG_PROPERTY',
      data: { field: 'toFolioId' },
    });
    await expect(owner.folio.get({ id: toB })).resolves.toMatchObject({
      totals: { charges: NIGHT },
    });
    await expect(owner.folio.get({ id: fromA })).resolves.toMatchObject({
      totals: { charges: NIGHT + 500 },
    });
  });

  it('payment.record on a B folio with propertyId A is not found', async () => {
    const { owner, a, b } = await estate();
    const ofB = await folioIn(owner, b);
    const payment = { folioId: ofB, method: 'cash' as const, amount: 100 };

    await expect(
      owner.payment.record({ propertyId: a.property.id, ...payment }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'folio' } });
    await expect(a.staff.payment.record(payment)).rejects.toMatchObject(refused(b.property.id));
    await expect(owner.folio.get({ id: ofB })).resolves.toMatchObject({ totals: { paid: 0 } });
    await expect(b.staff.payment.record(payment)).resolves.toMatchObject({ amount: 100 });
  });

  it('a payment key used on a Property B folio records a new payment in A, never B’s', async () => {
    const { owner, a, b } = await estate();
    const ofA = await folioIn(owner, a);
    const ofB = await folioIn(owner, b);
    const paid = { method: 'cash' as const, amount: 100, idempotencyKey: 'desk-press-1' };
    const theirs = await b.staff.payment.record({ folioId: ofB, ...paid });
    const ours = await a.staff.payment.record({ folioId: ofA, ...paid });

    expect(ours.id).not.toBe(theirs.id);
    expect(ours.folioId).toBe(ofA);
    await expect(a.staff.payment.record({ folioId: ofA, ...paid })).resolves.toMatchObject({
      id: ours.id,
    });
    await expect(owner.folio.get({ id: ofB })).resolves.toMatchObject({ totals: { paid: 100 } });
  });

  it('Property A staff cannot move a Property B charge, nor an own charge into B', async () => {
    const { owner, a, b } = await estate();
    const ofA = await folioIn(owner, a);
    const ofB = await folioIn(owner, b);
    const charge = { kind: 'fee' as const, description: 'Minibar', unitPrice: 500 };
    const theirs = await owner.folio.addCharge({ folioId: ofB, ...charge });
    const ours = await a.staff.folio.addCharge({ folioId: ofA, ...charge });

    await expect(
      a.staff.folio.transfer({ itemId: theirs.id, toFolioId: ofA }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(a.staff.folio.transfer({ itemId: ours.id, toFolioId: ofB })).rejects.toMatchObject(
      { code: 'WRONG_PROPERTY', data: { field: 'toFolioId' } },
    );
    await expect(owner.folio.get({ id: ofA })).resolves.toMatchObject({
      totals: { charges: NIGHT + 500 },
    });
    await expect(owner.folio.get({ id: ofB })).resolves.toMatchObject({
      totals: { charges: NIGHT + 500 },
    });
  });

  it('receipt.email of another property’s folio or receipt is not found', async () => {
    const { org, owner, a, b } = await estate();
    const ofA = await folioIn(owner, a);
    const ofB = await folioIn(owner, b);
    const paid = await owner.payment.request({ folioId: ofB, amount: NIGHT });
    const receipt = issueReceipt(org, paid.invoiceId ?? '');
    const to = 'guest@example.com';

    await expect(
      owner.receipt.email({ propertyId: a.property.id, folioId: ofB, id: receipt.id, to }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'folio' } });
    await expect(a.staff.receipt.email({ folioId: ofA, id: receipt.id, to })).rejects.toMatchObject(
      { code: 'NOT_FOUND', data: { record: 'receipt' } },
    );
    await expect(b.staff.receipt.email({ folioId: ofB, id: receipt.id, to })).resolves.toEqual({
      ok: true,
    });
  });

  it('receipt.print of a receipt from another folio is not found', async () => {
    const { org, owner, a } = await estate();
    const first = await folioIn(owner, a, 0);
    const second = await folioIn(owner, a, 1);
    const own = await owner.payment.request({ folioId: first, amount: NIGHT });
    const other = await owner.payment.request({ folioId: second, amount: NIGHT });
    const receipt = issueReceipt(org, own.invoiceId ?? '');
    const elsewhere = issueReceipt(org, other.invoiceId ?? '');

    await expect(a.staff.receipt.print({ folioId: first, id: receipt.id })).resolves.toMatchObject({
      paperSize: '80mm',
    });
    await expect(a.staff.receipt.print({ folioId: first, id: elsewhere.id })).rejects.toMatchObject(
      { code: 'NOT_FOUND', data: { record: 'receipt' } },
    );
  });

  it('Property A staff reach no Property B folio, charge, payment or receipt', async () => {
    const { org, owner, a, b } = await estate();
    const ofB = await folioIn(owner, b);

    const item = await owner.folio.addCharge({
      folioId: ofB,
      kind: 'fee',
      description: 'Minibar',
      unitPrice: 500,
    });

    const cash = await owner.payment.record({ folioId: ofB, method: 'cash', amount: 100 });
    const online = await owner.payment.request({ folioId: ofB, amount: NIGHT });
    const receipt = issueReceipt(org, online.invoiceId ?? '');
    const { staff } = a;
    const B = refused(b.property.id);

    await expect(staff.folio.get({ id: ofB })).rejects.toMatchObject(B);
    await expect(staff.folio.setClosed({ id: ofB, closed: true })).rejects.toMatchObject(B);
    await expect(
      staff.folio.addCharge({ folioId: ofB, kind: 'fee', unitPrice: 1 }),
    ).rejects.toMatchObject(B);
    await expect(
      staff.folio.adjust({ folioId: ofB, description: 'Fix', amount: -1 }),
    ).rejects.toMatchObject(B);
    await expect(staff.folio.voidItem({ itemId: item.id, reason: 'Wrong' })).rejects.toMatchObject(
      B,
    );
    await expect(staff.payment.request({ folioId: ofB })).rejects.toMatchObject(B);
    await expect(
      staff.payment.cancelRecorded({ paymentId: cash.id, reason: 'Wrong' }),
    ).rejects.toMatchObject(B);
    await expect(
      staff.payment.refundRecorded({ paymentId: cash.id, amount: 1, reason: 'Back' }),
    ).rejects.toMatchObject(B);
    await expect(
      staff.payment.refund({ paymentId: online.id, reason: 'Back' }),
    ).rejects.toMatchObject(B);
    await expect(staff.payment.refresh({ paymentId: online.id })).rejects.toMatchObject(B);
    await expect(staff.payment.gateways({ propertyId: b.property.id })).rejects.toMatchObject(B);
    await expect(staff.receipt.list({ folioId: ofB })).rejects.toMatchObject(B);
    await expect(
      staff.receipt.setBuyer({ paymentId: online.id, taxReceipt: false }),
    ).rejects.toMatchObject(B);
    await expect(staff.receipt.resend({ paymentId: online.id })).rejects.toMatchObject(B);
    await expect(staff.receipt.print({ folioId: ofB, id: receipt.id })).rejects.toMatchObject(B);
    await expect(
      staff.receipt.email({ folioId: ofB, id: receipt.id, to: 'guest@example.com' }),
    ).rejects.toMatchObject(B);
    await expect(owner.folio.get({ id: ofB })).resolves.toMatchObject({
      status: 'open',
      totals: { charges: NIGHT + 500, paid: 100 },
    });
  });

  it('folio.list needs a property and lists only its folios', async () => {
    const { org, owner, a, b } = await estate();
    const ofA = await folioIn(owner, a);
    const list: AnyProcedure = router.folio.list;
    const member = memberAs(org, undefined, `owner-${org}`, 'owner');

    await folioIn(owner, b);

    await expect(call(list, {}, { context: { member } })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });

    const listed = await a.staff.folio.list({ propertyId: a.property.id });

    expect(listed.items.map((folio) => folio.id)).toEqual([ofA]);
    await expect(a.staff.folio.list({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
  });

  it('payment.reconcileBankTransfers for A matches only A folios', async () => {
    const { owner, a, b } = await estate();
    const account = { bankCode: '050000', accountNumber: '5012345678', recipient: 'Khan LLC' };

    await owner.property.setBankTransfer({ propertyId: a.property.id, on: true, ...account });

    const ofB = await owner.reservation.create({ ...stayOf(b, 3, 4), guests: [guest] });

    const input = {
      propertyId: a.property.id,
      bankCode: account.bankCode,
      accountNumber: account.accountNumber,
      currency: 'MNT',
      lines: [{ id: 'bank-1', amount: NIGHT, date: null, description: `Deposit ${ofB.number}` }],
    };

    await expect(a.staff.payment.reconcileBankTransfers(input)).resolves.toMatchObject({
      recorded: 0,
      exceptions: [{ id: 'bank-1', reason: 'unknown_reference' }],
    });
    await expect(b.staff.payment.reconcileBankTransfers(input)).rejects.toMatchObject(
      refused(a.property.id),
    );
    await expect(owner.reservation.get({ id: ofB.id })).resolves.toMatchObject({
      status: 'pending',
      folio: { totals: { paid: 0 } },
    });
  });
});
