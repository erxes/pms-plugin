import { describe, expect, it } from 'vite-plus/test';
import { changeOf, isUnpaid, keyedTender, leftToPay, owedOf } from '@/restaurant/utils/pay.ts';

const open = { folioId: null, reservationId: null, due: 50_000, balance: null };

describe('what a check still asks for', () => {
  it('is what it is due while it has no folio', () => {
    expect(owedOf(open)).toBe(50_000);
  });

  it('is what its own folio has left once billed', () => {
    expect(owedOf({ ...open, folioId: 'folio', balance: 30_000 })).toBe(30_000);
  });

  it('is what it is due once billed, until its balance is known', () => {
    expect(owedOf({ ...open, folioId: 'folio' })).toBe(50_000);
  });

  it('is what it was due when charged to a room, whatever the stay folio holds', () => {
    expect(owedOf({ ...open, folioId: 'folio', reservationId: 'stay', balance: 900_000 })).toBe(
      50_000,
    );
  });
});

describe('what is left to pay', () => {
  it('is what is owed with nothing handed yet', () => {
    expect(leftToPay(50_000, [])).toBe(50_000);
  });

  it('takes off what each tender pays, not what it gave', () => {
    expect(
      leftToPay(50_000, [
        { amount: 20_000, given: 20_000 },
        { amount: 10_000, given: 15_000 },
      ]),
    ).toBe(20_000);
  });

  it('is nothing, never less, once the tenders cover it', () => {
    expect(leftToPay(10_000, [{ amount: 30_000, given: 30_000 }])).toBe(0);
  });

  it('counts the cash only once after it is on the folio and the QR code failed', () => {
    // 50k due, 20k cash taken: the billed folio has 30k left and the tenders are cleared.
    const owed = owedOf({ ...open, folioId: 'folio', balance: 30_000 });

    expect(leftToPay(owed, [])).toBe(30_000);
  });
});

describe('the change to give back', () => {
  it('is nothing without tenders', () => {
    expect(changeOf([])).toBe(0);
  });

  it('adds what each tender gave over what it paid', () => {
    expect(
      changeOf([
        { amount: 10_000, given: 20_000 },
        { amount: 5_000, given: 5_000 },
        { amount: 1_000, given: 1_500 },
      ]),
    ).toBe(10_500);
  });
});

describe('the amount on the keypad', () => {
  it('pays what is left when nothing is typed', () => {
    expect(keyedTender('', 'card', 2_350_000, 'MNT')).toEqual({
      amount: 2_350_000,
      given: 2_350_000,
      tooMuch: false,
    });
  });

  it('pays 23 500 of 50 000 cash, the rest is change', () => {
    expect(keyedTender('50000', 'cash', 2_350_000, 'MNT')).toEqual({
      amount: 2_350_000,
      given: 5_000_000,
      tooMuch: false,
    });
  });

  it('pays part by card, and refuses a card for more than is left', () => {
    expect(keyedTender('10000', 'card', 2_350_000, 'MNT').amount).toBe(1_000_000);
    expect(keyedTender('30000', 'card', 2_350_000, 'MNT').tooMuch).toBe(true);
  });
});

describe('a billed check with money still to take', () => {
  const billed = { ...open, status: 'closed' as const, folioId: 'folio', balance: 30_000 };

  it('is one whose own folio has a balance', () => {
    expect(isUnpaid(billed)).toBe(true);
    expect(isUnpaid({ ...billed, balance: 0 })).toBe(false);
  });

  it('is neither an open check nor one on a room bill', () => {
    expect(isUnpaid({ ...open, status: 'open' })).toBe(false);
    expect(isUnpaid({ ...billed, reservationId: 'stay' })).toBe(false);
  });
});
