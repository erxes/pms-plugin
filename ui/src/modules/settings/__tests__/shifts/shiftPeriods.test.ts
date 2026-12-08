import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vite-plus/test';
import { PeriodRows } from '@/settings/components/shifts/ShiftPeriods.tsx';

// Core supplies i18n and the RPC client in the browser; the page's English text is enough here.
vi.mock('react-i18next', () => ({
  useTranslation: () => ({
    t: (key: string, text?: string | Record<string, unknown>, values?: Record<string, unknown>) => {
      const said = typeof text === 'string' ? text : key;
      const facts = typeof text === 'object' ? text : (values ?? {});

      return said.replaceAll(/\{\{(\w+)\}\}/g, (_, name: string) => String(facts[name]));
    },
  }),
}));

vi.mock('~/orpc.ts', () => ({ orpc: {}, PLUGIN: 'pms' }));

const page = (periods: { name: string; startsAt: string; endsAt: string }[]) =>
  renderToStaticMarkup(
    createElement(PeriodRows, {
      rows: periods.map((period, index) => ({ ...period, key: String(index) })),
      onChange: () => undefined,
    }),
  );

describe('shift times in settings', () => {
  it('an overnight period shows "20:00 – 08:00 (next day)"', () => {
    const html = page([
      { name: 'Day', startsAt: '08:00', endsAt: '20:00' },
      { name: 'Night', startsAt: '20:00', endsAt: '08:00' },
    ]);

    expect(html).toContain('08:00 – 20:00');
    expect(html).toContain('20:00 – 08:00 (next day)');
    expect(html).not.toContain('08:00 – 20:00 (next day)');
  });

  it('saving an equal start and end shows the error', () => {
    const html = page([{ name: 'Day', startsAt: '08:00', endsAt: '08:00' }]);

    expect(html).toContain('A shift ends at another time than it starts');
  });
});
