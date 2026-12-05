import { NOT_GIVEN_BACK, NO_EBARIMT_CONFIG } from '@pms/api/receipt-errors';

/**
 * Why a payment's receipt needs another try, from the error PMS kept or core gave: which of the
 * row's sentences says it, and core's own words, if any, said after it as they came.
 */
export type ReceiptError =
  | { kind: 'not-answered' }
  | { kind: 'no-config' }
  | { kind: 'not-given-back'; reason?: string }
  | { kind: 'refused'; reason?: string };

/** `error` null: the tax service has not answered in time. */
export const receiptErrorOf = (error: string | null): ReceiptError => {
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
