import { describe, expect, it } from 'vite-plus/test';
import type { RecordFields } from '@/audit/fields/types.ts';
import { changeLines, entryText } from '@/audit/components/changeLines.ts';

const FIELDS: RecordFields = {
  status: {
    label: 'Status',
    kind: { kind: 'enum', values: { pending: 'Pending', confirmed: 'Confirmed' } },
  },
  amount: { label: 'Amount', kind: { kind: 'money' } },
  notes: { label: 'Notes', kind: { kind: 'text' } },
  pin_hash: { label: 'PIN', kind: { kind: 'changed' } },
  search_text: { label: 'Search', kind: { kind: 'hidden' } },
};

describe('the fields an audit entry shows', () => {
  it('shows both sides of a change, in the order the fields are listed', () => {
    const lines = changeLines(
      {
        action: 'updated',
        changes: {
          amount: { from: 100, to: 200 },
          status: { from: 'pending', to: 'confirmed' },
        },
      },
      FIELDS,
    );

    expect(lines).toMatchObject([
      { column: 'status', show: 'both', before: 'pending', after: 'confirmed' },
      { column: 'amount', show: 'both', before: 100, after: 200 },
    ]);
  });

  it('shows what a created record was given and what a deleted one held, without blanks', () => {
    const changes = {
      status: { from: 'pending', to: 'pending' },
      amount: { from: null, to: null },
      notes: { from: '', to: '' },
      pin_hash: { from: {}, to: {} },
    };

    expect(changeLines({ action: 'created', changes }, FIELDS)).toMatchObject([
      { column: 'status', show: 'after', after: 'pending' },
    ]);
    expect(changeLines({ action: 'deleted', changes }, FIELDS)).toMatchObject([
      { column: 'status', show: 'before', before: 'pending' },
    ]);
  });

  it('says only that a secret changed, and leaves out hidden and unknown columns', () => {
    const lines = changeLines(
      {
        action: 'updated',
        changes: {
          pin_hash: { from: 'a', to: 'b' },
          search_text: { from: 'x', to: 'y' },
          added_later: { from: 1, to: 2 },
        },
      },
      FIELDS,
    );

    expect(lines).toEqual([{ column: 'pin_hash', spec: FIELDS.pin_hash, show: 'changed' }]);
    expect(changeLines({ action: 'updated', changes: { added_later: { to: 2 } } }, FIELDS)).toEqual(
      [],
    );
  });

  it('reads the text a column of the entry changed with', () => {
    expect(entryText({ changes: { currency: { to: 'USD' } } }, 'currency')).toBe('USD');
    expect(entryText({ changes: { source_type: { from: 'room_night' } } }, 'source_type')).toBe(
      'room_night',
    );
    expect(entryText({ changes: { currency: { from: 'MNT' } } }, 'currency')).toBe('MNT');
    expect(entryText({ changes: { amount: { to: 1 } } }, 'currency')).toBeUndefined();
  });
});
