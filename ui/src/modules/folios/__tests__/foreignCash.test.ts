import { describe, expect, it } from 'vite-plus/test';
import { changeOf, foreignChoices } from '@/folios/utils/foreignCash.ts';

describe('foreign cash at the desk', () => {
  it('gives back what the cash is worth over what is due', () => {
    expect(changeOf(34_500_000, 30_000_000)).toBe(4_500_000);
  });

  it('gives no change when the cash covers less than is due', () => {
    expect(changeOf(20_000_000, 30_000_000)).toBe(0);
  });

  it('keeps all the cash as a deposit when nothing is due', () => {
    expect(changeOf(20_000_000, 0)).toBe(0);
    expect(changeOf(20_000_000, -5_000)).toBe(0);
  });

  it('offers the common currencies, never the property’s own', () => {
    expect(foreignChoices('MNT', [])).toEqual(['CNY', 'EUR', 'GBP', 'JPY', 'KRW', 'RUB', 'USD']);
    expect(foreignChoices('USD', [])).not.toContain('USD');
  });

  it('keeps a currency the property takes that is not a common one', () => {
    expect(foreignChoices('MNT', ['THB'])).toContain('THB');
  });
});
