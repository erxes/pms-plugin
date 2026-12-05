import { NOT_GIVEN_BACK } from '@pms/api/receipt-errors';
import { describe, expect, it } from 'vite-plus/test';
import mn from '~/i18n/mn.json';
import { receiptErrorCopy, receiptErrorOf } from '@/folios/utils/receiptErrors.ts';
import {
  nextReadIn,
  POLL_MS,
  REREAD_FOR_MS,
  REREAD_MS,
  type ReceiptState,
} from '@/folios/utils/receiptStates.ts';
import { NO_CONFIG } from './receiptFixtures.ts';

const translated = new Map<string, string>(Object.entries(mn));

/** A translation's first sentence. */
const first = (key: string) => translated.get(key)?.split('.')[0];

/** Every error PMS keeps or core gives, as the row and the receipts list get it. */
const ERRORS = [null, NO_CONFIG, `${NOT_GIVEN_BACK} (PosAPI is offline)`, 'PosAPI refused'];

describe('the sentence said before core’s own words', () => {
  it.each(ERRORS)('is in Mongolian for both members: %s', (error) => {
    const said = receiptErrorOf(error);

    for (const canRetry of [true, false]) {
      expect(translated.get(receiptErrorCopy(said, canRetry).key)).toBeTruthy();
    }
  });

  it.each(ERRORS.filter((error) => error !== NO_CONFIG))(
    'asks a member without a Retry button to have another member retry: %s',
    (error) => {
      const said = receiptErrorOf(error);
      const toRetry = receiptErrorCopy(said, true);
      const toAsk = receiptErrorCopy(said, false);

      expect(toAsk.key).not.toBe(toRetry.key);
      expect(toAsk.defaultValue).toContain('Ask a member who takes payments');
      expect(translated.get(toAsk.key)).toContain('эрхтэй ажилтнаар');
      expect(translated.get(toAsk.key)).not.toContain('гаргана уу');
    },
  );

  it('says the same config to set up to both, as neither issues it from here', () => {
    const said = receiptErrorOf(NO_CONFIG);

    expect(receiptErrorCopy(said, false)).toEqual(receiptErrorCopy(said, true));
  });

  it('starts a viewer’s refusal as a cashier’s does, so the cause reads the same', () => {
    const said = receiptErrorOf('PosAPI refused');

    expect(first(receiptErrorCopy(said, false).key)).toBe(first(receiptErrorCopy(said, true).key));
  });
});

describe('when the receipts are read again', () => {
  const NOW = 1_000_000;
  const issuing = new Map<string, ReceiptState>([['pay-1', { kind: 'issuing' }]]);
  const unread = new Map<string, ReceiptState>([['pay-1', { kind: 'unavailable' }]]);
  const known = new Map<string, ReceiptState>([['pay-1', { kind: 'print', receiptId: 'rcp-1' }]]);

  it('soon while a receipt is on its way', () => {
    expect(nextReadIn(issuing, { unreadSince: null, now: NOW })).toBe(POLL_MS);
  });

  it('slower after a failed read, so a blip heals without a click', () => {
    expect(nextReadIn(unread, { unreadSince: NOW - 5_000, now: NOW })).toBe(REREAD_MS);
    expect(REREAD_MS).toBeGreaterThan(POLL_MS);
  });

  it('no more once reads have failed for a while: the row’s button reads again', () => {
    expect(nextReadIn(unread, { unreadSince: NOW - REREAD_FOR_MS, now: NOW })).toBe(false);
  });

  it('never once every receipt is known, failing read or not', () => {
    expect(nextReadIn(known, { unreadSince: NOW - 5_000, now: NOW })).toBe(false);
    expect(nextReadIn(known, { unreadSince: null, now: NOW })).toBe(false);
    expect(nextReadIn(new Map(), { unreadSince: null, now: NOW })).toBe(false);
  });
});
