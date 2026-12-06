import { describe, expect, it } from 'vite-plus/test';
import { receiptErrorCopy, receiptErrorOf } from '@/folios/utils/receiptErrors.ts';
import {
  anyIssuing,
  receiptButtonOf,
  receiptLeadsOf,
  receiptStateOf,
  receiptStatesOf,
} from '@/folios/utils/receiptStates.ts';
import { cash, facts, LATE, receipt } from './receiptFixtures.ts';

const CORE_SAYS = 'PosAPI did not confirm this receipt (Request timed out).';

const recorded = cash({ receiptInvoiceId: 'inv-1' });

const held = receipt({ status: 'unconfirmed', billId: null, error: CORE_SAYS });

describe('a payment whose receipt the tax service did not confirm', () => {
  it('shows it as unconfirmed with core’s words, not as a refusal to retry', () => {
    expect(receiptStateOf(recorded, facts([held]))).toEqual({
      kind: 'unconfirmed',
      error: CORE_SAYS,
    });
  });

  it('stays unconfirmed however long ago it was asked for', () => {
    expect(receiptStateOf(recorded, facts([held], { now: LATE }))).toEqual({
      kind: 'unconfirmed',
      error: CORE_SAYS,
    });
  });

  it('prints the receipt sent again once core has one in force', () => {
    const sentAgain = receipt({ id: 'rcp-2', billId: 'BILL-2' });
    const aside = { ...held, inactiveAt: new Date(LATE).toISOString() };

    expect(receiptStateOf(recorded, facts([sentAgain, aside]))).toEqual({
      kind: 'print',
      receiptId: 'rcp-2',
    });
  });

  it('prints no old receipt while the one replacing it is unconfirmed', () => {
    // A buyer change or partial refund sends a replacement; the old one stays in force until
    // the replacement is confirmed, but it may already be cancelled at the tax service.
    const old = receipt({ id: 'rcp-0', billId: 'BILL-0' });
    const replacing = { ...held, id: 'rcp-1' };

    expect(receiptStateOf(recorded, facts([replacing, old]))).toEqual({
      kind: 'unconfirmed',
      error: CORE_SAYS,
    });
  });

  it('prints the receipt staff recorded as issued from the eBarimt portal', () => {
    const issued = { ...held, status: 'success' as const, billId: '0'.repeat(33), error: null };

    expect(receiptStateOf(recorded, facts([issued]))).toEqual({
      kind: 'print',
      receiptId: 'rcp-1',
    });
  });

  it('offers no button to anyone, as only core’s settings send it again', () => {
    const state = receiptStateOf(recorded, facts([held]));

    expect(receiptButtonOf(state, true)).toBeNull();
    expect(receiptButtonOf(state, false)).toBeNull();
  });

  it('stops reading again, as nothing more comes until staff act', () => {
    expect(anyIssuing(receiptStatesOf([recorded], facts([held])))).toBe(false);
  });

  it('is shown on the payment confirmation like on the folio’s row', () => {
    const states = receiptStatesOf([recorded], facts([held]));

    expect(receiptLeadsOf(['pay-1'], states)).toEqual(['pay-1']);
    expect(states.get('pay-1')).toEqual({ kind: 'unconfirmed', error: CORE_SAYS });
  });

  it('tells every member to check the eBarimt portal, then core’s own words', () => {
    const said = receiptErrorOf(CORE_SAYS, true);

    expect(said).toEqual({ kind: 'unconfirmed', reason: CORE_SAYS });
    expect(receiptErrorCopy(said, true)).toEqual(receiptErrorCopy(said, false));
    expect(receiptErrorCopy(said, true).defaultValue).toContain('eBarimt portal');
    expect(receiptErrorOf(null, true)).toEqual({ kind: 'unconfirmed' });
  });
});
