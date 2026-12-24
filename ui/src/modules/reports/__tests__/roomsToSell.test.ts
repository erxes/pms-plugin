import { describe, expect, it } from 'vite-plus/test';
import { roomsToSellRows, sellTone } from '@/reports/utils/roomsToSell.ts';

const night = (day: string, available: number) => ({
  night: day,
  total: 4,
  blocked: 0,
  sold: 4 - available,
  held: 0,
  available,
});

describe('rooms to sell', () => {
  it('keeps each type with its nights and the fewest rooms left over the period', () => {
    const { days, rows } = roomsToSellRows({
      nextChangeIn: null,
      roomTypes: [
        {
          roomTypeId: 'a',
          name: 'Double',
          nights: [night('2027-01-01', 3), night('2027-01-02', 1), night('2027-01-03', 2)],
        },
        {
          roomTypeId: 'b',
          name: 'Suite',
          nights: [night('2027-01-01', 0), night('2027-01-02', -1), night('2027-01-03', 4)],
        },
      ],
    });

    expect(days).toEqual(['2027-01-01', '2027-01-02', '2027-01-03']);
    expect(rows.map((row) => [row.name, row.lowest?.available])).toEqual([
      ['Double', 1],
      ['Suite', -1],
    ]);
    expect(rows[1]?.nights.map((cell) => cell.available)).toEqual([0, -1, 4]);
  });

  it('has no lowest figure for a type without nights, and no days without types', () => {
    expect(roomsToSellRows({ nextChangeIn: null, roomTypes: [] })).toEqual({ days: [], rows: [] });
    expect(
      roomsToSellRows({
        nextChangeIn: null,
        roomTypes: [{ roomTypeId: 'a', name: 'Double', nights: [] }],
      }).rows,
    ).toMatchObject([{ lowest: null }]);
  });

  it('marks nights with none left, and with two or fewer', () => {
    expect([-1, 0, 1, 2, 3].map((available) => sellTone({ available, total: 4 }))).toEqual([
      'none',
      'none',
      'few',
      'few',
      'plenty',
    ]);
  });

  it('does not warn about a small type whose rooms are all free', () => {
    expect(sellTone({ available: 1, total: 1 })).toBe('plenty');
    expect(sellTone({ available: 1, total: 2 })).toBe('few');
  });
});
