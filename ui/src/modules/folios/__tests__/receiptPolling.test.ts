import { describe, expect, it } from 'vite-plus/test';
import {
  anyIssuing,
  invoicesOnRows,
  receiptChangeKey,
  receiptStatesOf,
  withLive,
} from '@/folios/utils/receiptStates.ts';
import { cash, facts, LATE, NO_CONFIG, receipt } from './receiptFixtures.ts';

describe('reading receipt states again', () => {
  it('goes on while a receipt is on its way and stops once none is', () => {
    const waiting = receiptStatesOf([cash()], facts());

    expect(anyIssuing(waiting)).toBe(true);
    expect(anyIssuing(receiptStatesOf([cash({ receiptError: NO_CONFIG })], facts()))).toBe(false);
    expect(anyIssuing(receiptStatesOf([cash()], facts([], { now: LATE })))).toBe(false);
    expect(
      anyIssuing(receiptStatesOf([cash({ receiptInvoiceId: 'inv-1' })], facts([receipt()]))),
    ).toBe(false);
  });

  it('takes the payments’ receipt fields from the newer read', () => {
    const live = [{ ...cash(), receiptError: NO_CONFIG }];

    expect(withLive([cash()], live)).toEqual([cash({ receiptError: NO_CONFIG })]);
    expect(withLive([cash()], undefined)).toEqual([cash()]);
    // A payment the newer read does not have yet keeps what the folio said.
    expect(withLive([cash(), cash({ id: 'pay-2' })], live)[1]).toEqual(cash({ id: 'pay-2' }));
  });

  it('reads the folio again only when a payment or a receipt changed', () => {
    const live = [cash()];
    const key = receiptChangeKey(live, []);

    expect(receiptChangeKey([cash()], [])).toBe(key);
    expect(receiptChangeKey([cash({ receiptError: NO_CONFIG })], [])).not.toBe(key);
    expect(receiptChangeKey([cash({ receiptInvoiceId: 'inv-1' })], [])).not.toBe(key);
    expect(receiptChangeKey(live, [receipt({ status: 'pending' })])).not.toBe(key);
    expect(receiptChangeKey(live, [receipt({ status: 'pending' })])).not.toBe(
      receiptChangeKey(live, [receipt()]),
    );
  });

  it('names the invoices the rows stand for, failed receipts included', () => {
    const recorded = cash({ receiptInvoiceId: 'inv-1' });
    const imported = cash({ id: 'pay-2', receiptable: false, receiptInvoiceId: 'inv-2' });
    const payments = [recorded, imported];
    const failed = receipt({ status: 'failed', error: 'Timeout' });

    expect(invoicesOnRows(payments, receiptStatesOf(payments, facts([failed])))).toEqual(
      new Set(['inv-1']),
    );
  });
});
