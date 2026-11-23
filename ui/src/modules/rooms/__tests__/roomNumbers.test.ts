import { describe, expect, it } from 'vite-plus/test';
import { roomNumbers } from '@/rooms/utils/roomNumbers.ts';

describe('room numbers pasted in bulk', () => {
  it('keeps the order, leading zeroes and room labels across paste separators', () => {
    expect(roomNumbers(' 009..011 , West-12\r\n\t A-21 \tB-21, \n')).toEqual({
      numbers: ['009', '010', '011', 'West-12', 'A-21', 'B-21'],
    });
    expect(roomNumbers('0..0,007..007')).toEqual({ numbers: ['0', '007'] });
    expect(roomNumbers(' , \t\r\n')).toEqual({ numbers: [] });
  });

  it.each([
    '19..18',
    '1...3',
    '1..3B',
    'A..B',
    '-1..2',
    '9007199254740992..2',
    '2..9007199254740992',
  ])('refuses a malformed or unsafe range %s', (value) =>
    expect(roomNumbers(value)).toEqual({ issue: 'range', value }),
  );

  it('allows 200 rooms and refuses ranges or combined entries above the limit', () => {
    expect(roomNumbers('001..200')).toEqual({
      numbers: Array.from({ length: 200 }, (_, index) => String(index + 1).padStart(3, '0')),
    });
    expect(roomNumbers('001..201')).toEqual({ issue: 'limit', value: '001..201' });
    expect(roomNumbers('0..9007199254740991')).toEqual({
      issue: 'limit',
      value: '0..9007199254740991',
    });
    const { numbers } = roomNumbers('001..199,B-1');

    expect(numbers).toHaveLength(200);
    expect(numbers?.at(-1)).toBe('B-1');
    expect(roomNumbers('001..199,B-1,B-2')).toEqual({ issue: 'limit', value: 'B-2' });
  });

  it('reports the offending duplicate, including overlaps with ranges', () => {
    expect(roomNumbers('304..310, 307')).toEqual({ issue: 'duplicate', value: '307' });
    expect(roomNumbers('West-1\n west-1')).toEqual({ issue: 'duplicate', value: 'west-1' });
    expect(roomNumbers('2ß,2SS')).toEqual({ numbers: ['2ß', '2SS'] });
  });

  it('accepts labels of up to 30 characters', () => {
    const number = 'A'.repeat(30);
    const tooLong = number + '1';

    expect(roomNumbers(number)).toEqual({ numbers: [number] });
    expect(roomNumbers(tooLong)).toEqual({ issue: 'length', value: tooLong });
  });
});
