import { describe, expect, it } from 'vite-plus/test';
import {
  RECEIPT_WAIT_MS,
  receiptLeadsOf,
  receiptStateOf,
  receiptStatesOf,
} from '@/folios/utils/receiptStates.ts';
import { cash, facts, receipt, retry, SOON } from './receiptFixtures.ts';

/** The confirmation just took `pay-1`, the server having first answered at `since`. */
const awaited = (since: number | null) => ({ paymentIds: new Set(['pay-1']), since });

describe('the receipts a payment confirmation shows', () => {
  it('shows one receipt for a split taken at once, on its largest payment', () => {
    const card = cash({ id: 'pay-1', method: 'card', amount: 8_000_00, receiptGroupId: 'grp' });
    const paidInCash = cash({ id: 'pay-2', amount: 12_000_00, receiptGroupId: 'grp' });
    const states = receiptStatesOf([card, paidInCash], facts());

    expect(receiptLeadsOf(['pay-1', 'pay-2'], states)).toEqual(['pay-2']);
  });

  it('shows one receipt each for payments taken one after another', () => {
    const first = cash({ id: 'pay-1' });
    const second = cash({ id: 'pay-2' });
    const states = receiptStatesOf([first, second], facts());

    expect(receiptLeadsOf(['pay-1', 'pay-2'], states)).toEqual(['pay-1', 'pay-2']);
  });

  it('shows nothing for a payment that gets no receipt, or one not read yet', () => {
    const other = cash({ id: 'pay-1', method: 'other', receiptable: false });
    const states = receiptStatesOf([other], facts());

    expect(receiptLeadsOf(['pay-1', 'pay-unread'], states)).toEqual([]);
  });

  it('shows the group’s receipt when the payment taken is not the one carrying it', () => {
    const lead = cash({ id: 'pay-1', amount: 15_000_00, receiptGroupId: 'grp' });
    const taken = cash({ id: 'pay-2', amount: 5_000_00, receiptGroupId: 'grp' });
    const states = receiptStatesOf([lead, taken], facts());

    expect(receiptLeadsOf(['pay-2'], states)).toEqual(['pay-1']);
  });
});

describe('a QR payment confirmed as paid', () => {
  const qr = cash({
    method: 'invoice',
    invoiceId: 'inv-1',
    receiptable: false,
    receiptRequestedAt: null,
  });

  it('is on its way while core issues its receipt, then prints it in one press', () => {
    expect(receiptStateOf(qr, facts([], { awaited: awaited(SOON) }))).toEqual({ kind: 'issuing' });
    expect(receiptStateOf(qr, facts([], { awaited: awaited(null) }))).toEqual({ kind: 'issuing' });
    expect(receiptStateOf(qr, facts([receipt()], { awaited: awaited(SOON) }))).toEqual({
      kind: 'print',
      receiptId: 'rcp-1',
    });
  });

  it('offers to send it again once core has not issued it in time, or refused it', () => {
    const late = SOON + RECEIPT_WAIT_MS + 1;
    const refused = receipt({ status: 'failed', error: 'Timeout' });

    expect(receiptStateOf(qr, facts([], { awaited: awaited(SOON), now: late }))).toEqual(
      retry(null),
    );
    expect(receiptStateOf(qr, facts([refused], { awaited: awaited(SOON) }))).toEqual(
      retry('Timeout', 'rcp-1'),
    );
  });

  it('stays out of the way on the folio, where it was not just taken', () => {
    expect(receiptStateOf(qr, facts())).toEqual({ kind: 'none' });
    expect(
      receiptStateOf(qr, facts([], { awaited: { paymentIds: new Set(['pay-2']), since: SOON } })),
    ).toEqual({ kind: 'none' });
  });
});
