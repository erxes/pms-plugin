import { describe, expect, it } from 'vite-plus/test';
import { atTestGateway, isWaiting, refundOffer } from '@/folios/utils/paymentValues.ts';

describe('a QR payment still waiting', () => {
  it('waits before the first answer and while pending', () => {
    expect(isWaiting(undefined)).toBe(true);
    expect(isWaiting('pending')).toBe(true);
  });

  it.each(['paid', 'expired', 'failed', 'cancelled', 'refunded'])('stops once %s', (status) => {
    expect(isWaiting(status)).toBe(false);
  });
});

describe('an invoice at core’s test gateway', () => {
  const gateways = [
    { id: 'qpay-1', key: 'qpay' },
    { id: 'demo-1', key: 'test' },
  ];

  it('is told by the gateway core made it at', () => {
    expect(atTestGateway(gateways, 'demo-1')).toBe(true);
  });

  it('is not one at a real gateway, an unknown one or core’s default', () => {
    expect(atTestGateway(gateways, 'qpay-1')).toBe(false);
    expect(atTestGateway(gateways, 'gone-1')).toBe(false);
    expect(atTestGateway(gateways, null)).toBe(false);
  });
});

describe('what a refund offers', () => {
  const card = {
    amount: 300_000,
    paidAmount: 300_000,
    refundedAmount: 50_000,
    currency: null,
    foreignAmount: null,
    foreignRefunded: 0,
    changeGiven: 0,
  };

  it('offers the guest’s credit, at most what the payment still holds', () => {
    expect(refundOffer(card, -100_000)).toEqual({ left: 250_000, offered: 100_000 });
    expect(refundOffer(card, -400_000)).toEqual({ left: 250_000, offered: 250_000 });
  });

  it('offers nothing while the guest owes or is square', () => {
    expect(refundOffer(card, 0)).toEqual({ left: 250_000, offered: 0 });
    expect(refundOffer(card, 80_000)).toEqual({ left: 250_000, offered: 0 });
  });

  it('counts foreign cash in its own notes, at the rate it was taken', () => {
    // 100 USD taken at 3 450 for a 300 000 bill: 45 000 went back as change.
    const dollars = {
      ...card,
      refundedAmount: 0,
      currency: 'USD',
      foreignAmount: 10_000,
      changeGiven: 45_000,
    };

    expect(refundOffer(dollars, -34_500)).toEqual({ left: 8695, offered: 1000 });
    expect(refundOffer(dollars, -1_000_000)).toEqual({ left: 8695, offered: 8695 });
  });
});
