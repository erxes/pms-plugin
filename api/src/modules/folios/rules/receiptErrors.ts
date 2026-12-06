/**
 * The `receiptError` texts PMS writes on a folio payment itself; the UI says each in the
 * member's language. Any other `receiptError` is core's refusal, kept as core worded it.
 */

/** No eBarimt config to issue on: the property's, or the organisation's default, is missing or off. */
export const NO_EBARIMT_CONFIG = 'Set up an eBarimt config for this property';

/** Core did not replace or return the receipt after a refund; a refusal appends ` (<core's text>)`. */
export const NOT_GIVEN_BACK = 'eBarimt receipt not updated after refund: retry';
