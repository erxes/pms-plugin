import { describe, expect, it } from 'vite-plus/test';
import mn from '~/i18n/mn.json';
import { statementHtml, type StatementWords } from '@/folios/utils/statement.ts';

const translated = new Map<string, string>(Object.entries(mn));

const words: StatementWords = {
  t: (text) => translated.get(text) ?? `missing: ${text}`,
  money: (amount) => `${amount}₮`,
  day: (value) => value,
  moment: (value) => new Date(value).toISOString().slice(0, 16),
  chargeName: (item) => item.description,
  methodName: (method) => method,
  now: '2026-12-21 11:00',
};

const item = (line: {
  serviceDate?: string;
  description?: string;
  taxAmount?: number;
  amount?: number;
  voidedAt?: Date;
}) => ({
  serviceDate: '2026-12-20',
  description: 'Room night',
  sourceType: null,
  quantity: 1,
  taxAmount: 10_000,
  amount: 110_000,
  voidedAt: null,
  ...line,
});

const payment = (paid: {
  method?: 'card' | 'bank_transfer';
  paidAmount?: number;
  refundedAmount?: number;
}) => ({
  createdAt: new Date('2026-12-20T09:30:00Z'),
  method: 'cash' as const,
  paidAmount: 100_000,
  refundedAmount: 0,
  ...paid,
});

const folio = {
  number: 'F-0007',
  name: null,
  customerName: 'Bat <Dorj>',
  groupName: null,
  reservationNumber: 'R-0012',
  roomNumber: '204',
  checkIn: '2026-12-20',
  checkOut: '2026-12-22',
  items: [
    item({}),
    item({ serviceDate: '2026-12-21', description: 'Minibar', taxAmount: 500, amount: 5_500 }),
    item({ description: 'Late check-in (discount)', taxAmount: -2_000, amount: -22_000 }),
    item({ description: 'Wrong room', taxAmount: 9_999, amount: 99_999, voidedAt: new Date() }),
  ],
  payments: [
    payment({}),
    payment({ method: 'card', paidAmount: 0 }),
    payment({ method: 'bank_transfer', refundedAmount: 6_500 }),
  ],
  totals: { charges: 93_500, paid: 200_000, refunded: 6_500, balance: -100_000 },
};

const property = {
  name: 'Khan Hotel',
  address: 'Peace Avenue 1',
  city: 'Ulaanbaatar',
  country: '',
  postalCode: '',
  phone: '7700 0000',
  email: '',
};

/** What each closing tag ends: a line, or a cell of a row. Every other tag leaves no text. */
const ENDS: [RegExp, string][] = [
  [/^<\/(title|tr|p|h\d|dd|span)>$/u, '\n'],
  [/^<\/(td|th|dt)>$/u, ' | '],
];

/** The page's text, row by row: the markup split off and read only for where lines end. */
const textOf = (html: string) =>
  html
    .split(/(<[^>]*>)/u)
    .map((part, at, parts) => {
      if (part.startsWith('<')) return ENDS.find(([tag]) => tag.test(part))?.[1] ?? '';

      if (parts[at - 1] === '<style>') return '';

      return part.replaceAll('&lt;', '<').replaceAll('&gt;', '>');
    })
    .join('')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);

describe('the printed folio statement', () => {
  const html = statementHtml(folio, property, words);
  const lines = textOf(html);

  it('names the hotel, the guest, the reservation, the room and the stay, in Mongolian', () => {
    expect(lines).toEqual(
      expect.arrayContaining([
        'Khan Hotel',
        'Peace Avenue 1, Ulaanbaatar',
        '7700 0000',
        'Тооцооны хуудас',
      ]),
    );
    expect(html).toContain('<dt>Фолио</dt><dd>F-0007</dd>');
    expect(html).toContain('<dt>Зочин</dt><dd>Bat &lt;Dorj&gt;</dd>');
    expect(html).toContain('<dt>Захиалга</dt><dd>R-0012</dd>');
    expect(html).toContain('<dt>Өрөө</dt><dd>204</dd>');
    expect(html).toContain('<dt>Ирэх өдөр</dt><dd>2026-12-20</dd>');
    expect(html).toContain('<dt>Гарах өдөр</dt><dd>2026-12-22</dd>');
    expect(html).not.toContain('missing:');
  });

  it('lists each charge in force by day with its tax, and leaves out voided ones', () => {
    expect(lines).toEqual(
      expect.arrayContaining([
        '2026-12-20 | Room night | 1 | 10000₮ | 110000₮ |',
        '2026-12-21 | Minibar | 1 | 500₮ | 5500₮ |',
        '2026-12-20 | Late check-in (discount) | 1 | -2000₮ | -22000₮ |',
      ]),
    );
    expect(html).not.toContain('Wrong room');
  });

  it('lists what was paid and given back, then the totals with the tax in them', () => {
    expect(lines).toEqual(
      expect.arrayContaining([
        '2026-12-20T09:30 | cash | 100000₮ |  |',
        '2026-12-20T09:30 | bank_transfer | 100000₮ | 6500₮ |',
        'Тооцоо | 93500₮ |',
        'Үүнээс татвар | 8500₮ |',
        'Төлсөн | 200000₮ |',
        'Буцаан олгосон | 6500₮ |',
        'Илүү төлсөн | -100000₮ |',
        'Зочны гарын үсэг',
      ]),
    );
    expect(html).not.toContain('| card |');
  });

  it('prints on A4, says when there is nothing to list and what is still due', () => {
    const empty = statementHtml(
      {
        ...folio,
        items: [],
        payments: [],
        totals: { charges: 0, paid: 0, refunded: 0, balance: 0 },
      },
      property,
      words,
    );

    expect(empty).toContain('@page { size: A4');
    expect(textOf(empty)).toEqual(
      expect.arrayContaining([
        'Тооцоо нэмээгүй байна |',
        'Төлбөр бүртгээгүй байна |',
        'Төлөх үлдэгдэл | 0₮ |',
      ]),
    );
    expect(textOf(empty)).not.toContain('Буцаан олгосон | 0₮ |');
  });
});
