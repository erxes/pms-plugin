import { describe, expect, it } from 'vite-plus/test';
import { restrictionFieldsOf } from '@/rates/utils/restrictionFields.ts';
import { rulesOf } from '@/rates/utils/restrictionRules.ts';

const open = {
  stopSell: false,
  closedToArrival: false,
  closedToDeparture: false,
  minStay: null,
  maxStay: null,
};

const formOf = (entries: [string, string][]) => {
  const form = new FormData();

  for (const [name, value] of entries) form.append(name, value);

  return form;
};

describe('a restriction in words', () => {
  it('refuses nothing when no rule is set', () => {
    expect(rulesOf(open)).toEqual([]);
  });

  it('lists the closed nights before the stay length', () => {
    expect(rulesOf({ ...open, closedToDeparture: true, stopSell: true, minStay: 2 })).toEqual([
      { kind: 'stopSell' },
      { kind: 'closedToDeparture' },
      { kind: 'minStay', nights: 2 },
    ]);
  });

  it('reads a stay length from either end or both', () => {
    expect(rulesOf({ ...open, maxStay: 7 })).toEqual([{ kind: 'maxStay', nights: 7 }]);
    expect(rulesOf({ ...open, minStay: 2, maxStay: 5 })).toEqual([
      { kind: 'stayBetween', min: 2, max: 5 },
    ]);
    expect(rulesOf({ ...open, minStay: 3, maxStay: 3 })).toEqual([
      { kind: 'stayExactly', nights: 3 },
    ]);
  });
});

describe('a restriction from its form', () => {
  it('reads every field, since an update replaces the whole row', () => {
    const form = formOf([
      ['dateFrom', '2026-12-24'],
      ['dateTo', '2026-12-26'],
      ['daysOfWeek', '5'],
      ['daysOfWeek', '6'],
      ['closedToArrival', 'on'],
      ['minStay', '2'],
      ['maxStay', ''],
      ['roomTypeId', 'room-type-1'],
      ['ratePlanId', 'none'],
      ['appliesTo', 'channels'],
    ]);

    expect(restrictionFieldsOf(form)).toEqual({
      dateFrom: '2026-12-24',
      dateTo: '2026-12-26',
      daysOfWeek: [5, 6],
      stopSell: false,
      closedToArrival: true,
      closedToDeparture: false,
      minStay: 2,
      maxStay: null,
      roomTypeId: 'room-type-1',
      ratePlanId: null,
      appliesTo: 'channels',
    });
  });

  it('takes no weekdays or all seven as every day, and an unknown scope as everywhere', () => {
    const week = ['0', '1', '2', '3', '4', '5', '6'].map((day): [string, string] => [
      'daysOfWeek',
      day,
    ]);

    expect(restrictionFieldsOf(formOf([...week, ['appliesTo', 'desk']]))).toMatchObject({
      daysOfWeek: null,
      appliesTo: 'everywhere',
    });
    expect(restrictionFieldsOf(formOf([]))).toMatchObject({
      daysOfWeek: null,
      roomTypeId: null,
      appliesTo: 'everywhere',
    });
  });
});
