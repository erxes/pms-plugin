import { expect, it } from 'vite-plus/test';
import { newOpeningType, openingInventory } from '@/calendar/utils/openingInventory.ts';

const row = (name: string, entry: string) => ({ ...newOpeningType(name), entry });

it('previews padded ranges and pasted numbers under their own room types', () => {
  const first = { ...row('Standard', ' 001 - 003, 010–011\nA-101\tB203'), nightly: '180000' };
  const second = row('Suite', '201..202');

  expect(openingInventory([first, second])).toMatchObject({
    count: 9,
    valid: true,
    groups: [
      { ...first, rooms: ['001', '002', '003', '010', '011', 'A-101', 'B203'] },
      { ...second, rooms: ['201', '202'] },
    ],
  });
});

it('flags both types that claim the same room and counts that room once', () => {
  const result = openingInventory([row('Standard', 'A-101,102'), row('Suite', 'a-101,201')]);

  expect(result).toMatchObject({
    count: 3,
    valid: false,
    groups: [{ overlap: 'A-101' }, { overlap: 'a-101' }],
  });
});

it('flags duplicate type names even when their room numbers differ', () => {
  const result = openingInventory([row(' Suite ', '201'), row('suite', '202'), row('Twin', '301')]);

  expect(result).toMatchObject({
    valid: false,
    groups: [{ repeatedName: true }, { repeatedName: true }, { repeatedName: false }],
  });
});

it.each([
  [' ', '101'],
  ['Suite', ''],
  ['Suite', '201,201'],
  ['Suite', '300–201'],
  ['Suite', '001–201'],
])('prevents submission with an incomplete or invalid row (%j, %j)', (name, entry) => {
  expect(openingInventory([row('Standard', '401'), row(name, entry)]).valid).toBe(false);
});
