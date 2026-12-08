import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { createElement, Fragment } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vite-plus/test';
import { useDayShiftColumns } from '@/reports/components/DayShifts.tsx';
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
    // Like useMoney, core's formatter reads the language core's i18n sets.
    useFormat: () => ({ date: String, dateTime: String, number: String }),
  };
});

vi.mock('~/orpc.ts', () => ({
  orpc: {
    property: {
      list: { queryOptions: () => ({ queryKey: ['properties'], queryFn: () => ({ items: [] }) }) },
    },
  },
  PLUGIN: 'pms',
}));

const closed: Shift = {
  id: 'shift-1',
  propertyId: 'property-1',
  drawerId: 'drawer-1',
  drawerName: 'Reception',
  holderId: 'member-1',
  periodName: 'Night',
  periodEndsAt: new Date('2026-12-08T00:00:00Z'),
  openedAt: new Date('2026-12-07T12:00:00Z'),
  openingExpected: 5_000_000,
  openingCounted: 4_900_000,
  openingReason: 'Change was short',
  closedAt: new Date('2026-12-08T00:10:00Z'),
  closedBy: 'member-1',
  closingExpected: 14_900_000,
  closingCounted: 14_900_000,
  closingReason: '',
  leftInDrawer: 5_000_000,
  totals: [
    { method: 'cash', currency: null, amount: 10_000_000 },
    { method: 'card', currency: null, amount: 2_500_000 },
  ],
  expectedCash: 14_900_000,
  overdue: false,
  foreignCounts: [],
  expectedForeign: [],
};

// The report table does not render on the server, so each of its cells renders here as it shows.
const Cells = ({ shift }: { shift: Shift }) =>
  useDayShiftColumns('USD', () => 'Bold').map((column) =>
    createElement(Fragment, { key: column.header }, column.header, ': ', column.cell(shift), '\n'),
  );

const table = (shifts: Shift[]) =>
  renderToStaticMarkup(
    createElement(
      QueryClientProvider,
      { client: new QueryClient() },
      shifts.map((shift) => createElement(Cells, { key: shift.id, shift })),
    ),
  ).replaceAll(/<[^>]+>/g, '');

describe('a closed day’s shifts', () => {
  it('shows each shift’s drawer, counts, difference with its reason and takings by method', () => {
    const page = table([closed]);

    expect(page).toContain('Reception');
    expect(page).toContain('Night');
    expect(page).toContain('$49,000.00');
    expect(page).toContain('$1,000.00 short');
    expect(page).toContain('Change was short');
    expect(page).toContain('Cash $100,000.00');
    expect(page).toContain('Card $25,000.00');
  });
});
