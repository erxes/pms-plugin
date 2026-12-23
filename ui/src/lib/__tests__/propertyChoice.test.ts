import { describe, expect, it } from 'vite-plus/test';
import { createGeneralUtils, createProcedureUtils } from '@orpc/tanstack-query';
import { forgottenOnSwitch, paramsAfterSwitch, resolveProperty } from '~/lib/propertyChoice.ts';

const A = { id: 'a' };
const B = { id: 'b' };
const every = { all: true, propertyId: null };

describe('resolveProperty', () => {
  it('an unknown ?property= is not replaced by another property', () => {
    expect(
      resolveProperty({
        requested: 'x',
        current: null,
        stored: 'a',
        properties: [A, B],
        access: every,
      }),
    ).toEqual({ kind: 'not-found', requested: 'x' });
  });

  it('a known ?property= wins over the stored choice', () => {
    expect(
      resolveProperty({
        requested: 'b',
        current: null,
        stored: 'a',
        properties: [A, B],
        access: every,
      }),
    ).toEqual({ kind: 'chosen', id: 'b' });
  });

  it('an assigned member always lands on their property', () => {
    expect(
      resolveProperty({
        requested: 'b',
        current: null,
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
        current: null,
        stored: 'a',
        properties: [A],
        access: { all: false, propertyId: null },
      }),
    ).toEqual({ kind: 'unassigned' });
  });

  it('a stale stored choice falls to the only property only when there is exactly one', () => {
    expect(
      resolveProperty({
        requested: null,
        current: null,
        stored: 'gone',
        properties: [A],
        access: every,
      }),
    ).toEqual({ kind: 'chosen', id: 'a' });
    expect(
      resolveProperty({
        requested: null,
        current: null,
        stored: 'gone',
        properties: [A, B],
        access: every,
      }),
    ).toEqual({ kind: 'none' });
  });

  it('a tab keeps its own property when another tab switches', () => {
    expect(
      resolveProperty({
        requested: null,
        current: 'a',
        stored: 'b',
        properties: [A, B],
        access: every,
      }),
    ).toEqual({ kind: 'chosen', id: 'a' });
  });

  it('a link to another property waits for the switch in a tab that has one', () => {
    expect(
      resolveProperty({
        requested: 'b',
        current: 'a',
        stored: 'a',
        properties: [A, B],
        access: every,
      }),
    ).toEqual({ kind: 'chosen', id: 'a' });
  });

  it('a first visit starts in the first property', () => {
    expect(
      resolveProperty({
        requested: null,
        current: null,
        stored: null,
        properties: [A, B],
        access: every,
      }),
    ).toEqual({ kind: 'chosen', id: 'a' });
  });

  it('no properties leaves nothing to choose', () => {
    expect(
      resolveProperty({
        requested: null,
        current: null,
        stored: null,
        properties: [],
        access: every,
      }),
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
    const next = paramsAfterSwitch(new URLSearchParams('panel=p1&hall=h1&queue=overdue'), 'b');

    expect([...next.keys()]).toEqual(['property']);
  });

  it('paramsAfterSwitch drops the POS pane with the old property', () => {
    const next = paramsAfterSwitch(new URLSearchParams('pane=tables&outlet=o1'), 'b');

    expect([...next.keys()]).toEqual(['property']);
  });
});

// The keys oRPC gives TanStack Query, built the way `src/orpc.ts` builds them.
const query = (path: string[], input?: unknown) =>
  createProcedureUtils(async () => null, { path }).queryKey({ input });

describe('forgottenOnSwitch', () => {
  const cache = {
    plugin: createGeneralUtils(['pms']).key(),
    kept: [
      createGeneralUtils(['pms', 'property', 'list']).key(),
      createGeneralUtils(['pms', 'settings', 'me']).key(),
    ],
  };

  it('keeps the property list and the member', () => {
    expect(forgottenOnSwitch(query(['pms', 'property', 'list']), cache)).toBe(false);
    expect(forgottenOnSwitch(query(['pms', 'settings', 'me']), cache)).toBe(false);
  });

  it('drops the previous property’s records', () => {
    const reservations = query(['pms', 'reservation', 'list'], { propertyId: 'a' });

    expect(forgottenOnSwitch(reservations, cache)).toBe(true);
    expect(forgottenOnSwitch(query(['pms', 'property', 'get'], { id: 'a' }), cache)).toBe(true);
  });

  it('leaves core’s queries in the shared cache', () => {
    expect(forgottenOnSwitch(query(['users', 'list'], { limit: 100 }), cache)).toBe(false);
  });
});
