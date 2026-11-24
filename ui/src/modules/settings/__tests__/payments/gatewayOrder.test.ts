import { describe, expect, it } from 'vite-plus/test';
import { movedGateway, toggledGateway } from '@/settings/utils/gatewayOrder.ts';

describe('a property’s gateway order', () => {
  it('puts a newly ticked gateway last and keeps the others where they were', () => {
    expect(toggledGateway(['stripe', 'qpay'], 'storepay', true)).toEqual([
      'stripe',
      'qpay',
      'storepay',
    ]);
    expect(toggledGateway(['stripe', 'qpay', 'storepay'], 'qpay', false)).toEqual([
      'stripe',
      'storepay',
    ]);
    expect(toggledGateway(['stripe'], 'stripe', true)).toEqual(['stripe']);
  });

  it('keeps every tick of a quick run of clicks', () => {
    const clicks: [string, boolean][] = [
      ['a', true],
      ['b', true],
      ['a', false],
      ['c', true],
      ['a', true],
    ];

    expect(clicks.reduce((ids, [id, on]) => toggledGateway(ids, id, on), [] as string[])).toEqual([
      'b',
      'c',
      'a',
    ]);
  });

  it('moves one place at a time and stops at either end', () => {
    expect(movedGateway(['a', 'b', 'c'], 'c', -1)).toEqual(['a', 'c', 'b']);
    expect(movedGateway(['a', 'b', 'c'], 'a', 1)).toEqual(['b', 'a', 'c']);
    expect(movedGateway(['a', 'b', 'c'], 'a', -1)).toEqual(['a', 'b', 'c']);
    expect(movedGateway(['a', 'b', 'c'], 'c', 1)).toEqual(['a', 'b', 'c']);
    expect(movedGateway(['a', 'b'], 'x', 1)).toEqual(['a', 'b']);
  });
});
