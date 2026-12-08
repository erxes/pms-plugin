import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vite-plus/test';
import { CloseShiftFields } from '@/shifts/components/CloseShiftPanel.tsx';
import { OpenShiftFields } from '@/shifts/components/OpenShiftPanel.tsx';
import { ShiftBarView } from '@/shifts/components/ShiftBar.tsx';
import type * as Ui from 'erxes-ui';
import type { Shift } from '@/shifts/types.ts';

// Core supplies i18n in the browser; the page's English text in English money is enough here.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, text?: string | Record<string, unknown>, values?: Record<string, unknown>) => {
      const said = typeof text === 'string' ? text : key;
      const facts = typeof text === 'object' ? text : (values ?? {});

      return said.replaceAll(/\{\{(\w+)\}\}/g, (_, name: string) => String(facts[name]));
    },
  }),
}));

vi.mock('erxes-ui', async (load) => {
  const ui = await load<typeof Ui>();

  return {
    ...ui,
    useMoney: () => (amount: number, currency: string) => ui.formatMoney(amount, currency, 'en'),
  };
});

vi.mock('~/orpc.ts', () => ({ orpc: {}, PLUGIN: 'pms' }));

const shift = (overrides: Partial<Shift> = {}): Shift => ({
  id: 'shift-1',
  propertyId: 'property-1',
  drawerId: 'drawer-1',
  drawerName: 'Front desk',
  holderId: 'member-1',
  periodName: 'Day',
  periodEndsAt: new Date('2026-12-08T12:00:00Z'),
  openedAt: new Date('2026-12-08T00:00:00Z'),
  openingExpected: 50_000,
  openingCounted: 50_000,
  openingReason: '',
  closedAt: null,
  closedBy: null,
  closingExpected: null,
  closingCounted: null,
  closingReason: '',
  leftInDrawer: null,
  totals: [
    { method: 'cash', currency: null, amount: 120_000 },
    { method: 'card', currency: null, amount: 300_000 },
  ],
  expectedCash: 170_000,
  overdue: false,
  foreignCounts: [],
  expectedForeign: [],
  ...overrides,
});

const closePanel = (counted: string) =>
  renderToStaticMarkup(
    createElement(CloseShiftFields, {
      shift: shift(),
      currency: 'USD',
      counted,
      onCounted: () => undefined,
      foreign: [],
      typed: {},
      onTyped: () => undefined,
    }),
  );

const openPanel = (counted: string) =>
  renderToStaticMarkup(
    createElement(OpenShiftFields, {
      drawers: [{ id: 'drawer-1', name: 'Front desk', expected: 50_000, expectedForeign: [] }],
      currency: 'USD',
      drawerId: undefined,
      onDrawer: () => undefined,
      counted,
      onCounted: () => undefined,
      foreign: [],
      typed: {},
      onTyped: () => undefined,
    }),
  );

// The drawer is even in dollars but should hold €100.00.
const foreignPanel = (eur: string) =>
  renderToStaticMarkup(
    createElement(CloseShiftFields, {
      shift: shift({ expectedForeign: [{ currency: 'EUR', amount: 10_000 }] }),
      currency: 'USD',
      counted: '1700',
      onCounted: () => undefined,
      foreign: ['EUR'],
      typed: { EUR: eur },
      onTyped: () => undefined,
    }),
  );

const bar = (overdue: boolean) =>
  renderToStaticMarkup(
    createElement(ShiftBarView, {
      shift: shift({ overdue }),
      currency: 'MNT',
      onOpen: () => undefined,
      onView: () => undefined,
      onCash: () => undefined,
      onClose: () => undefined,
    }),
  );

describe('cash shifts', () => {
  it('the close panel shows the difference and asks for a reason when counts differ', () => {
    // The drawer should hold $1,700.00: $1,650 counted is $50.00 short.
    const short = closePanel('1650');

    expect(short).toContain('Difference');
    expect(short).toContain('$50.00');
    expect(short).toContain('short');
    expect(short).toContain('Say why the count differs');

    const even = closePanel('1700');

    expect(even).not.toContain('Say why the count differs');
  });

  it('the open panel shows what the last shift left and asks for a reason when the count differs', () => {
    // The last shift left $500.00 in the drawer: $480 counted is $20.00 short.
    const short = openPanel('480');

    expect(short).toContain('Expected cash');
    expect(short).toContain('$500.00');
    expect(short).toContain('$20.00');
    expect(short).toContain('Say why the count differs from what the last shift left');

    expect(openPanel('500')).not.toContain('Say why the count differs');
  });

  it('the close panel counts each foreign currency and asks why one is short', () => {
    const short = foreignPanel('90');

    expect(short).toContain('Counted EUR');
    expect(short).toContain('€100.00');
    expect(short).toContain('Say why the count differs');
    expect(foreignPanel('100')).not.toContain('Say why the count differs');
  });

  it('an overdue shift shows the overdue badge', () => {
    expect(bar(true)).toContain('Overdue');
    expect(bar(false)).not.toContain('Overdue');
    expect(bar(false)).toContain('Front desk');
  });
});
