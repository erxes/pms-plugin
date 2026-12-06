import { describe, expect, it } from 'vite-plus/test';
import { RECEIPT_WAIT_MS, receiptStateOf, receiptStatesOf } from '@/folios/utils/receiptStates.ts';
import { ASKED, cash, facts, LATE, NO_CONFIG, receipt, retry, SOON } from './receiptFixtures.ts';

describe('the eBarimt action of a payment row', () => {
  it('waits while the receipt is on its way, then prints it once core issued it', () => {
    const recorded = cash({ receiptInvoiceId: 'inv-1' });

    expect(receiptStateOf(cash(), facts())).toEqual({ kind: 'issuing' });
    expect(receiptStateOf(recorded, facts())).toEqual({ kind: 'issuing' });
    expect(receiptStateOf(recorded, facts([receipt({ status: 'pending' })]))).toEqual({
      kind: 'issuing',
    });
    expect(receiptStateOf(recorded, facts([receipt()]))).toEqual({
      kind: 'print',
      receiptId: 'rcp-1',
    });
  });

  it('prints the receipt in force, not one replaced or another payment’s', () => {
    const receipts = [
      receipt({ id: 'other', invoiceId: 'inv-2' }),
      receipt({ id: 'old', inactiveAt: ASKED.toISOString() }),
      receipt({ id: 'return', kind: 'return' }),
      receipt({ id: 'now' }),
    ];

    expect(receiptStateOf(cash({ receiptInvoiceId: 'inv-1' }), facts(receipts))).toEqual({
      kind: 'print',
      receiptId: 'now',
    });
  });

  it('offers to send again a receipt core failed to issue, on its invoice', () => {
    const failed = receipt({ status: 'failed', error: 'PosAPI is offline' });

    expect(receiptStateOf(cash({ receiptInvoiceId: 'inv-1' }), facts([failed]))).toEqual(
      retry('PosAPI is offline', 'rcp-1'),
    );
  });

  it('waits again for a failed receipt sent again, until core makes its next try', () => {
    const recorded = cash({ receiptInvoiceId: 'inv-1' });
    const failed = receipt({ status: 'failed', error: 'PosAPI is offline' });
    const resent = new Map([['inv-1', { receiptId: 'rcp-1', at: SOON }]]);

    expect(receiptStateOf(recorded, facts([failed], { resent }))).toEqual({ kind: 'issuing' });
    // Core's next try failed too: its own reason shows.
    expect(
      receiptStateOf(
        recorded,
        facts([receipt({ id: 'rcp-2', status: 'failed', error: 'Timeout' })], { resent }),
      ),
    ).toEqual(retry('Timeout', 'rcp-2'));
  });

  it('offers Issue for a payment from before receipts came from payments', () => {
    expect(receiptStateOf(cash({ receiptRequestedAt: null }), facts())).toEqual({
      kind: 'issue',
    });
  });

  it('offers Retry with the reason PMS kept, before anything else, even unread receipts', () => {
    const refused = cash({ receiptError: NO_CONFIG });

    expect(receiptStateOf(refused, facts())).toEqual(retry(NO_CONFIG));
    expect(receiptStateOf(refused, facts(undefined, { receipts: undefined }))).toEqual(
      retry(NO_CONFIG),
    );
    expect(
      receiptStateOf(refused, facts(undefined, { receipts: undefined, failed: true })),
    ).toEqual(retry(NO_CONFIG));
  });

  it('says so while core’s receipts are read, or when they could not be', () => {
    const recorded = cash({ receiptInvoiceId: 'inv-1' });

    expect(receiptStateOf(recorded, facts(undefined, { receipts: undefined }))).toEqual({
      kind: 'loading',
    });
    expect(
      receiptStateOf(recorded, facts(undefined, { receipts: undefined, failed: true })),
    ).toEqual({ kind: 'unavailable' });
  });

  it('offers Retry on a cancelled or refunded row whose receipt core did not give back', () => {
    const error = 'eBarimt receipt not updated after refund: retry';

    const cancelled = cash({
      status: 'cancelled',
      receiptable: false,
      receiptInvoiceId: 'inv-1',
      receiptError: error,
    });

    const refunded = cash({
      status: 'refunded',
      receiptable: false,
      receiptInvoiceId: 'inv-1',
      receiptError: `${error} (Bill not found)`,
    });

    // The receipt is still in force: printing it would claim money the hotel gave back.
    expect(receiptStateOf(cancelled, facts([receipt()]))).toEqual(retry(error));
    expect(receiptStateOf(refunded, facts([receipt()]))).toEqual(retry(refunded.receiptError));
  });

  it('offers to try again once the tax service has not answered in time, by server time', () => {
    expect(receiptStateOf(cash(), facts([], { now: LATE }))).toEqual(retry(null));
    expect(receiptStateOf(cash({ receiptInvoiceId: 'inv-1' }), facts([], { now: LATE }))).toEqual(
      retry(null),
    );
    // No server answer yet: never counted as late.
    expect(receiptStateOf(cash(), facts([], { now: null }))).toEqual({ kind: 'issuing' });
  });

  it('waits again from a Retry pressed long after the payment', () => {
    const later = ASKED.getTime() + 10 * RECEIPT_WAIT_MS;

    // `receipt.issue` and `receipt.resend` set `receiptRequestedAt` to the server's now.
    expect(
      receiptStateOf(
        cash({ receiptRequestedAt: new Date(later - 5_000) }),
        facts([], {
          now: later,
        }),
      ),
    ).toEqual({ kind: 'issuing' });
  });

  it('offers nothing for a payment that gets no receipt of its own', () => {
    const none = { kind: 'none' };

    // Imported, taken another way, or in another currency: the API says not receiptable.
    expect(receiptStateOf(cash({ receiptable: false, receiptRequestedAt: null }), facts())).toEqual(
      none,
    );
    expect(receiptStateOf(cash({ method: 'other', receiptable: false }), facts())).toEqual(none);
    // Cancelled once its receipt was given back.
    expect(
      receiptStateOf(
        cash({ status: 'cancelled', receiptable: false, receiptInvoiceId: 'inv-1' }),
        facts([
          receipt({ inactiveAt: ASKED.toISOString() }),
          receipt({ id: 'ret', kind: 'return' }),
        ]),
      ),
    ).toEqual(none);
  });

  it('leaves a gateway invoice to its own flow until it is paid and receipted', () => {
    const invoice = cash({
      method: 'invoice',
      status: 'pending',
      invoiceId: 'inv-1',
      receiptable: false,
      receiptRequestedAt: null,
    });

    const paid = { ...invoice, status: 'paid' as const };
    const failed = receipt({ status: 'failed', error: 'Timeout' });

    expect(receiptStateOf(invoice, facts([receipt()]))).toEqual({ kind: 'none' });
    expect(receiptStateOf(paid, facts())).toEqual({ kind: 'none' });
    expect(receiptStateOf(paid, facts([receipt()]))).toEqual({ kind: 'print', receiptId: 'rcp-1' });
    expect(receiptStateOf(paid, facts([failed]))).toEqual(retry('Timeout', 'rcp-1'));

    // Sent again from here: on its way, then late by the server's clock.
    const resent = new Map([['inv-1', { receiptId: 'rcp-1', at: SOON }]]);

    expect(receiptStateOf(paid, facts([failed], { resent }))).toEqual({ kind: 'issuing' });
    expect(
      receiptStateOf(paid, facts([failed], { resent, now: SOON + RECEIPT_WAIT_MS + 1 })),
    ).toEqual(retry(null));
  });
});

describe('the eBarimt action of payments taken together', () => {
  const card = cash({ id: 'pay-2', method: 'card', amount: 8_000_00, receiptGroupId: 'pay-1' });
  const split = [cash({ amount: 12_000_00 }), card];

  it('puts the one receipt on the largest of them', () => {
    const issued = split.map((payment) => ({ ...payment, receiptInvoiceId: 'inv-1' }));
    const alone = cash({ id: 'pay-3', amount: 5_000_00 });

    expect(Object.fromEntries(receiptStatesOf([...split, alone], facts()))).toEqual({
      'pay-1': { kind: 'issuing' },
      'pay-2': { kind: 'grouped', leadId: 'pay-1' },
      'pay-3': { kind: 'issuing' },
    });
    expect(Object.fromEntries(receiptStatesOf(issued, facts([receipt()])))).toEqual({
      'pay-1': { kind: 'print', receiptId: 'rcp-1' },
      'pay-2': { kind: 'grouped', leadId: 'pay-1' },
    });
  });

  it('puts it on the first of them when they are as large', () => {
    const even = [cash({ amount: 10_000_00 }), { ...card, amount: 10_000_00 }];

    expect(Object.fromEntries(receiptStatesOf(even, facts()))).toEqual({
      'pay-1': { kind: 'issuing' },
      'pay-2': { kind: 'grouped', leadId: 'pay-1' },
    });
    expect(Object.fromEntries(receiptStatesOf(even.toReversed(), facts()))).toEqual({
      'pay-1': { kind: 'grouped', leadId: 'pay-2' },
      'pay-2': { kind: 'issuing' },
    });
  });

  it('passes over a payment that holds no receipt any more, the larger one cancelled', () => {
    const cancelled = cash({
      amount: 12_000_00,
      status: 'cancelled',
      receiptable: false,
      receiptInvoiceId: 'inv-1',
    });

    const left = [cancelled, { ...card, receiptInvoiceId: 'inv-1' }];

    expect(Object.fromEntries(receiptStatesOf(left, facts([receipt({ id: 'rcp-2' })])))).toEqual({
      'pay-1': { kind: 'none' },
      'pay-2': { kind: 'print', receiptId: 'rcp-2' },
    });
  });

  it('shows the group’s refusal once, on the row that carries the receipt', () => {
    const refused = [
      cash({ amount: 8_000_00, receiptError: NO_CONFIG }),
      { ...card, amount: 12_000_00, receiptError: NO_CONFIG },
    ];

    expect(Object.fromEntries(receiptStatesOf(refused, facts()))).toEqual({
      'pay-1': { kind: 'grouped', leadId: 'pay-2' },
      'pay-2': retry(NO_CONFIG),
    });
  });

  it('keeps Retry on a refunded lead whose receipt core did not change', () => {
    const error = 'eBarimt receipt not updated after refund: retry';

    const refunded = [
      cash({
        amount: 12_000_00,
        status: 'refunded',
        receiptable: false,
        receiptInvoiceId: 'inv-1',
        receiptError: error,
      }),
      { ...card, receiptInvoiceId: 'inv-1', receiptError: error },
    ];

    expect(Object.fromEntries(receiptStatesOf(refunded, facts([receipt()])))).toEqual({
      'pay-1': retry(error),
      'pay-2': { kind: 'grouped', leadId: 'pay-1' },
    });
  });
});
