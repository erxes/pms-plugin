import { describe, expect, it } from 'vite-plus/test';
import { moneyText } from '~/lib/money.ts';

const spaced = (text: string) => text.replaceAll(' ', ' ');

describe('amounts as people read them', () => {
  it.each([
    [826_000_000, 'mn', '8,260,000 ₮'],
    [826_000_000, 'en', '8,260,000 ₮'],
    [0, 'mn', '0 ₮'],
    [-1_000_000, 'mn', '-10,000 ₮'],
    [123_450, 'mn', '1,235 ₮'],
    [14_727_273, 'mn', '147,273 ₮'],
    [-40, 'mn', '0 ₮'],
  ])(
    'tugrik %i in %s reads %s, in whole tugrik',
    (amount, language, text) => {
      expect(spaced(moneyText(amount, 'MNT', language))).toBe(text);
    },
  );

  it('other currencies keep their code and decimals', () => {
    expect(moneyText(1250, 'USD', 'en')).toBe('$12.50');
    expect(moneyText(500, 'JPY', 'en')).toBe('¥500');
  });
});
