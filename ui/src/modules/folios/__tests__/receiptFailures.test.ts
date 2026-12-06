import { NOT_GIVEN_BACK } from '@pms/api/receipt-errors';
import { describe, expect, it } from 'vite-plus/test';
import { receiptErrorOf } from '@/folios/utils/receiptErrors.ts';
import {
  anyIssuing,
  type ReceiptFacts,
  type ReceiptPayment,
  receiptLeadsOf,
  receiptStateOf,
  receiptStatesOf,
} from '@/folios/utils/receiptStates.ts';
import { cash, facts, LATE, NO_CONFIG, receipt, retry } from './receiptFixtures.ts';

describe('why a payment row offers Retry eBarimt', () => {
  it('says the tax service’s refusal in the member’s words, with core’s own after them', () => {
    expect(receiptErrorOf('eBarimt is off')).toEqual({ kind: 'refused', reason: 'eBarimt is off' });
    expect(receiptErrorOf('  ')).toEqual({ kind: 'refused' });
  });

  it('says what to set up when the property has no eBarimt config, with nothing of core’s', () => {
    expect(receiptErrorOf(NO_CONFIG)).toEqual({ kind: 'no-config' });
  });

  it('says the tax service did not answer in time, which has no words of core’s', () => {
    expect(receiptErrorOf(null)).toEqual({ kind: 'not-answered' });
  });

  it('says a refund core missed, its refusal without the brackets it came in', () => {
    expect(receiptErrorOf(`${NOT_GIVEN_BACK} (PosAPI is offline)`)).toEqual({
      kind: 'not-given-back',
      reason: 'PosAPI is offline',
    });
    expect(receiptErrorOf(NOT_GIVEN_BACK)).toEqual({ kind: 'not-given-back' });
  });
});

describe('a payment row whose receipt could not be read', () => {
  const recorded = cash({ receiptInvoiceId: 'inv-1' });

  it('says so, instead of waiting on, when the payments’ receipt fields could not be read', () => {
    const states = receiptStatesOf([recorded], facts([], { now: null, failed: true }));

    expect(states.get('pay-1')).toEqual({ kind: 'unavailable' });
    // Nothing is on its way any more: no 2-second polling, only slower re-reads (`nextReadIn`).
    expect(anyIssuing(states)).toBe(false);
  });

  it('says so too when only an earlier answer of theirs is kept', () => {
    expect(receiptStateOf(recorded, facts([], { failed: true }))).toEqual({ kind: 'unavailable' });
  });

  it('waits again once read again', () => {
    expect(receiptStateOf(recorded, facts([], { failed: false }))).toEqual({ kind: 'issuing' });
  });

  it('keeps what it already knows: Print, a refusal, or the wait running out', () => {
    expect(receiptStateOf(recorded, facts([receipt()], { failed: true }))).toEqual({
      kind: 'print',
      receiptId: 'rcp-1',
    });
    expect(
      receiptStateOf(cash({ receiptError: 'eBarimt is off' }), facts([], { failed: true })),
    ).toEqual(retry('eBarimt is off'));
    expect(receiptStateOf(recorded, facts([], { failed: true, now: LATE }))).toEqual(retry(null));
  });

  it('is shown on the confirmation as on the row, so its Retry can be pressed there', () => {
    const states = receiptStatesOf(
      [recorded],
      facts(undefined, { receipts: undefined, failed: true }),
    );

    expect(receiptLeadsOf(['pay-1'], states)).toEqual(['pay-1']);
  });
});

/** The payment's state on its row, and on the confirmation that just took it. */
const rowAndConfirmation = (payment: ReceiptPayment, read: ReceiptFacts, issues?: boolean) => {
  const row = receiptStatesOf([payment], read);

  const confirmation = receiptStatesOf([payment], {
    ...read,
    awaited: { paymentIds: new Set([payment.id]), since: read.now, issues },
  });

  return {
    row: row.get(payment.id),
    confirmation: confirmation.get(payment.id),
    shown: receiptLeadsOf([payment.id], confirmation),
  };
};

describe('a payment that gets no receipt, on its row and its confirmation alike', () => {
  const none = { row: { kind: 'none' }, confirmation: { kind: 'none' }, shown: [] };

  it('shows nothing for another currency or an imported payment: the API says not receiptable', () => {
    expect(
      rowAndConfirmation(cash({ receiptable: false, receiptRequestedAt: null }), facts()),
    ).toEqual(none);
  });

  it.each(['pending', 'expired', 'cancelled'] as const)(
    'shows nothing for a QR invoice %s, not paid',
    (status) => {
      const invoice = cash({
        method: 'invoice',
        status,
        invoiceId: 'inv-1',
        receiptable: false,
        receiptRequestedAt: null,
      });

      expect(rowAndConfirmation(invoice, facts())).toEqual(none);
    },
  );

  it('shows nothing for a paid QR invoice when core issues no receipt for the folio', () => {
    const paid = cash({
      method: 'invoice',
      invoiceId: 'inv-1',
      receiptable: false,
      receiptRequestedAt: null,
    });

    expect(rowAndConfirmation(paid, facts(), false)).toEqual(none);
  });

  it('says what to set up for a recorded payment when the property has no eBarimt config', () => {
    const state = retry(NO_CONFIG);

    expect(rowAndConfirmation(cash({ receiptError: NO_CONFIG }), facts())).toEqual({
      row: state,
      confirmation: state,
      shown: ['pay-1'],
    });
  });
});
