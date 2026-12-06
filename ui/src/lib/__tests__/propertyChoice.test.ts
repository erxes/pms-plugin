import { describe, expect, it } from 'vite-plus/test';
import {
  KEEP_ON_SWITCH,
  keptOnSwitch,
  paramsAfterSwitch,
  recordBelongs,
  resolveProperty,
} from '~/lib/propertyChoice.ts';

const A = { id: 'a' };
const B = { id: 'b' };
const every = { all: true, propertyId: null };

describe('resolveProperty', () => {
  it('an unknown ?property= is not replaced by another property', () => {
    expect(
      resolveProperty({ requested: 'x', stored: 'a', properties: [A, B], access: every }),
    ).toEqual({ kind: 'not-found', requested: 'x' });
  });

  it('a known ?property= wins over the stored choice', () => {
    expect(
      resolveProperty({ requested: 'b', stored: 'a', properties: [A, B], access: every }),
    ).toEqual({ kind: 'chosen', id: 'b' });
  });

  it('an assigned member always lands on their property', () => {
    expect(
      resolveProperty({
        requested: 'b',
        stored: 'b',
        properties: [A, B],
        access: { all: false, propertyId: 'a' },
      }),
    ).toEqual({ kind: 'chosen', id: 'a' });
  });

  it('an unassigned member gets the empty state', () => {
    expect(
      resolveProperty({
        requested: 'a',
        stored: 'a',
        properties: [A],
        access: { all: false, propertyId: null },
      }),
    ).toEqual({ kind: 'unassigned' });
  });

  it('a stale stored choice falls to the only property only when there is exactly one', () => {
    expect(
      resolveProperty({ requested: null, stored: 'gone', properties: [A], access: every }),
    ).toEqual({ kind: 'chosen', id: 'a' });
    expect(
      resolveProperty({ requested: null, stored: 'gone', properties: [A, B], access: every }),
    ).toEqual({ kind: 'none' });
  });

  it('a first visit starts in the first property', () => {
    expect(
      resolveProperty({ requested: null, stored: null, properties: [A, B], access: every }),
    ).toEqual({ kind: 'chosen', id: 'a' });
  });

  it('no properties leaves nothing to choose', () => {
    expect(
      resolveProperty({ requested: null, stored: null, properties: [], access: every }),
    ).toEqual({ kind: 'none' });
  });
});

describe('paramsAfterSwitch', () => {
  it('paramsAfterSwitch drops the open panel and filters', () => {
    const next = paramsAfterSwitch(
      new URLSearchParams('property=a&panel=r1&searchValue=bat&outlet=o1&status=open'),
      'b',
    );

    expect(next.get('panel')).toBeNull();
    expect(next.get('searchValue')).toBeNull();
    expect(next.get('outlet')).toBeNull();
    expect(next.get('property')).toBe('b');
    expect(next.get('status')).toBe('open');
  });

  it('paramsAfterSwitch drops the panel in settings too', () => {
    const next = paramsAfterSwitch(new URLSearchParams('panel=p1&hall=h1&rooms=1'), 'b');

    expect([...next.keys()]).toEqual(['property']);
  });
});

describe('keptOnSwitch', () => {
  it('keeps only the property list and the member', () => {
    expect(KEEP_ON_SWITCH).toHaveLength(2);
    expect(keptOnSwitch(['pms', 'property', 'list', { type: 'query' }])).toBe(true);
    expect(keptOnSwitch(['pms', 'settings', 'me'])).toBe(true);
    expect(keptOnSwitch(['pms', 'reservation', 'list', { input: { propertyId: 'a' } }])).toBe(
      false,
    );
    expect(keptOnSwitch(['pms', 'property'])).toBe(false);
  });
});

describe('recordBelongs', () => {
  it('recordBelongs refuses a record of the previous property', () => {
    expect(recordBelongs({ propertyId: 'a' }, 'b')).toBe(false);
    expect(recordBelongs(undefined, 'b')).toBe(false);
    expect(recordBelongs({ propertyId: 'b' }, 'b')).toBe(true);
  });
});
