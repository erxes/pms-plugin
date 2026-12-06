import { NOT_GIVEN_BACK, NO_EBARIMT_CONFIG } from '@pms/api/receipt-errors';

/**
 * Why a payment's receipt needs another try, from the error PMS kept or core gave: which of the
 * row's sentences says it, and core's own words, if any, said after it as they came.
 */
export type ReceiptError =
  | { kind: 'not-answered' }
  | { kind: 'no-config' }
  | { kind: 'not-given-back'; reason?: string }
  | { kind: 'refused'; reason?: string }
  // Core holds the receipt as unconfirmed: nothing to retry here, only to check and send again.
  | { kind: 'unconfirmed'; reason?: string };

/** A sentence of the `pms` namespace: its key and its English. */
interface Copy {
  key: string;
  defaultValue: string;
}

/** What each error says to a member who may issue the receipt again. */
const TO_RETRY: Record<ReceiptError['kind'], Copy> = {
  'not-answered': {
    key: 'ebarimt-not-answered',
    defaultValue: 'The tax service has not answered yet. Retry eBarimt.',
  },
  'no-config': {
    key: 'Set up an eBarimt config for this property',
    defaultValue: 'Set up an eBarimt config for this property',
  },
  'not-given-back': {
    key: 'ebarimt-not-given-back',
    defaultValue: 'The eBarimt was not changed after the refund. Retry eBarimt.',
  },
  refused: {
    key: 'ebarimt-refused',
    defaultValue:
      'The tax service refused the receipt. Check the eBarimt config, then retry eBarimt.',
  },
  unconfirmed: {
    key: 'ebarimt-unconfirmed',
    defaultValue:
      'The tax service did not confirm the receipt, so it may already be issued. Check the eBarimt portal, then open the invoice in Settings › Payments: use Already issued if the portal shows the bill, Send again if not.',
  },
};

/** The same, to a member who may not: whom to ask, as they get no button to press. */
const TO_ASK: Record<ReceiptError['kind'], Copy> = {
  'not-answered': {
    key: 'ebarimt-not-answered-ask',
    defaultValue:
      'The tax service has not answered yet. Ask a member who takes payments to retry eBarimt.',
  },
  'no-config': TO_RETRY['no-config'],
  'not-given-back': {
    key: 'ebarimt-not-given-back-ask',
    defaultValue:
      'The eBarimt was not changed after the refund. Ask a member who takes payments to retry eBarimt.',
  },
  refused: {
    key: 'ebarimt-refused-ask',
    defaultValue:
      'The tax service refused the receipt. Ask a member who takes payments to check the eBarimt config and retry eBarimt.',
  },
  // Sent again from core's settings, not from PMS: the same words for every member.
  unconfirmed: TO_RETRY.unconfirmed,
};

/** The sentence said before core's own words: what to do, or whom to ask when `canRetry` is not. */
export const receiptErrorCopy = (said: ReceiptError, canRetry: boolean): Copy =>
  (canRetry ? TO_RETRY : TO_ASK)[said.kind];

/**
 * `error` null: the tax service has not answered in time. `unconfirmed`: core holds the receipt
 * as unconfirmed, its error core's own words.
 */
export const receiptErrorOf = (error: string | null, unconfirmed = false): ReceiptError => {
  if (unconfirmed) return { kind: 'unconfirmed', reason: error?.trim() || undefined };

  if (error === null) return { kind: 'not-answered' };

  if (error === NO_EBARIMT_CONFIG) return { kind: 'no-config' };

  if (error.startsWith(NOT_GIVEN_BACK)) {
    // A refusal appends core's own text in brackets.
    const reason = error
      .slice(NOT_GIVEN_BACK.length)
      .trim()
      .replace(/^\((.*)\)$/su, '$1')
      .trim();

    return { kind: 'not-given-back', reason: reason || undefined };
  }

  return { kind: 'refused', reason: error.trim() || undefined };
};
