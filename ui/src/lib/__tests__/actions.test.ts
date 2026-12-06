import { describe, expect, it } from 'vite-plus/test';
import { openFormOf } from '~/lib/actions.ts';

/** A folio's form actions: recording a payment is offered only while the folio is open. */
const folioActions = (open: boolean) => [
  { key: 'charge', hidden: !open },
  { key: 'record', hidden: !open },
  { key: 'request', hidden: !open },
];

describe('the form a detail shows', () => {
  it('opens an action the record offers', () => {
    expect(openFormOf(folioActions(true), 'record', null)?.key).toBe('record');
    expect(openFormOf(folioActions(true), null, null)).toBeUndefined();
  });

  it('keeps a payment’s confirmation, and its Print, when the payment closes the folio', () => {
    // Recorded: the form is open (held) when the folio comes back closed.
    expect(openFormOf(folioActions(false), 'record', 'record')?.key).toBe('record');
    // A gateway payment paid while its request stays open, likewise.
    expect(openFormOf(folioActions(false), 'request', 'request')?.key).toBe('request');
  });

  it('opens nothing new on a closed folio', () => {
    // Done let go of the form: the closed folio offers no way to take another payment.
    expect(openFormOf(folioActions(false), 'record', null)).toBeUndefined();
    // Another form than the one held, such as a link to it, does not open either.
    expect(openFormOf(folioActions(false), 'charge', 'record')).toBeUndefined();
  });
});
