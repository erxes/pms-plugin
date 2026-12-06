import { describe, expect, it } from 'vite-plus/test';
import { isWaiting } from '@/folios/utils/paymentValues.ts';

describe('a QR payment still waiting', () => {
  it('waits before the first answer and while pending', () => {
    expect(isWaiting(undefined)).toBe(true);
    expect(isWaiting('pending')).toBe(true);
  });

  it.each(['paid', 'expired', 'failed', 'cancelled', 'refunded'])('stops once %s', (status) => {
    expect(isWaiting(status)).toBe(false);
  });
});
