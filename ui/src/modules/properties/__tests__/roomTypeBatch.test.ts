import { describe, expect, it } from 'vite-plus/test';
import { roomTypeBatch } from '@/properties/utils/roomTypeBatch.ts';

describe('room types pasted in bulk', () => {
  it('uses spreadsheet columns, defaults and the smallest allowed occupancy', () => {
    expect(roomTypeBatch('  Family Suite \t 4 \t 2 \r\n\r\nSingle\t1\nDouble\t\t\n', [])).toEqual({
      drafts: [
        {
          name: 'Family Suite',
          code: 'FS',
          maxOccupancy: 4,
          maxChildren: 2,
          maxAdults: 4,
          baseOccupancy: 2,
        },
        {
          name: 'Single',
          code: 'SINGLE',
          maxOccupancy: 1,
          maxChildren: 0,
          maxAdults: 1,
          baseOccupancy: 1,
        },
        {
          name: 'Double',
          code: 'DOUBLE',
          maxOccupancy: 2,
          maxChildren: 0,
          maxAdults: 2,
          baseOccupancy: 2,
        },
      ],
    });
    expect(roomTypeBatch(' \r\n\t ', [])).toEqual({ drafts: [] });
  });

  it('reserves existing and newly allocated codes regardless of case', () => {
    const existing = [
      { code: 'lv', name: 'Lake View' },
      { code: 'LV-2', name: 'Loft Villa' },
    ];

    expect(roomTypeBatch('Lakeside Village', existing).drafts?.[0]?.code).toBe('LV-3');

    const { drafts } = roomTypeBatch('Lakeside Village\nLoft View\n海景\n山景', existing);

    expect(drafts?.map(({ code }) => code)).toEqual(['LV-3', 'LV-4', 'RT', 'RT-2']);
  });

  it('shows the input line that duplicates an existing type or another row', () => {
    const existing = [{ code: 'FS', name: 'Family Suite' }];

    expect(roomTypeBatch('Double\n\nfamily suite', existing)).toEqual({
      issue: 'duplicate',
      line: 3,
      name: 'family suite',
    });
    expect(roomTypeBatch('Studio\nSTUDIO', [])).toEqual({
      issue: 'duplicate',
      line: 2,
      name: 'STUDIO',
    });
  });

  it.each(['\t2', 'Suite\t2\t0\textra', 'A'.repeat(201)])(
    'reports malformed columns on their original line',
    (row) => expect(roomTypeBatch('Double\n\n' + row, [])).toEqual({ issue: 'columns', line: 3 }),
  );

  it.each(['0', '51', '2.5', 'NaN', '2\t3', '2\t-1', '2\t1.5', '2\tkid'])(
    'reports invalid occupancy on the affected line',
    (occupancy) =>
      expect(roomTypeBatch('Suite\t' + occupancy, [])).toEqual({ issue: 'occupancy', line: 1 }),
  );

  it('allows field and row limits and reports an oversized spreadsheet', () => {
    const name = 'A'.repeat(200);

    expect(roomTypeBatch(name + '\t50\t50', []).drafts?.[0]).toMatchObject({
      name,
      maxOccupancy: 50,
      maxChildren: 50,
    });

    const rows = Array.from({ length: 51 }, (_, index) => 'Room ' + (index + 1));

    expect(roomTypeBatch(rows.slice(0, 50).join('\n'), []).drafts).toHaveLength(50);
    expect(roomTypeBatch(rows.join('\n'), [])).toEqual({ issue: 'limit' });
  });
});
