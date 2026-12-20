import { IconPrinter } from '@tabler/icons-react';
import { Button, toast, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { escapeHtml } from '~/lib/html.ts';
import { currencySign } from '~/lib/money.ts';
import { printPage } from '~/lib/printPage.ts';
import { useScopedProperty } from '~/lib/scopedProperty.ts';
import { useDaySummary } from '@/days/hooks/useDaySummary.ts';
import type { Audit } from '@/days/types.ts';
import { ReportDownload } from '@/reports/components/ReportDownload.tsx';
import type { CsvCell } from '@/reports/utils/csv.ts';

const PAGE_STYLE = `
  @page { size: A4; margin: 15mm; }
  body { margin: 0; font: 12px/1.5 system-ui, sans-serif; color: #000; }
  h1 { font-size: 18px; margin: 0; }
  .muted { color: #444; margin: 0 0 12px; }
  table { width: 100%; border-collapse: collapse; }
  th { text-align: left; padding: 10px 0 2px; border-bottom: 1px solid #000; }
  td { padding: 3px 0; border-bottom: 1px solid #ddd; }
  td.num { text-align: right; white-space: nowrap; }
`;

/** The summary's rows on an A4 page, one table with a heading row per section. */
const useSummaryPage = () => {
  const format = useFormat();

  const valueText = (value: CsvCell, unit: CsvCell) => {
    if (value === null) return '—';
    const text = typeof value === 'number' ? format.number(value) : value;

    if (unit === '%') return `${text}%`;

    return unit ? `${text} ${currencySign(String(unit))}` : text;
  };

  return (title: string, subtitle: string, [, ...rows]: CsvCell[][]) => {
    let section: CsvCell = null;

    const body = rows
      .map(([group, metric, value, unit]) => {
        const heading =
          group === section ? '' : `<tr><th colspan="2">${escapeHtml(String(group))}</th></tr>`;

        section = group ?? null;

        return (
          `${heading}<tr><td>${escapeHtml(String(metric))}</td>` +
          `<td class="num">${escapeHtml(valueText(value ?? null, unit ?? null))}</td></tr>`
        );
      })
      .join('');

    return (
      `<!doctype html><html><head><meta charset="utf-8"><title>${escapeHtml(title)}</title>` +
      `<style>${PAGE_STYLE}</style></head><body><h1>${escapeHtml(title)}</h1>` +
      `<p class="muted">${escapeHtml(subtitle)}</p><table>${body}</table></body></html>`
    );
  };
};

/** A closed day's summary: figures, reconciliation and exceptions, as a CSV or printed. */
export const DaySummary = ({ audit }: { audit: Audit }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const property = useScopedProperty();
  const summary = useDaySummary();
  const page = useSummaryPage();

  const print = () =>
    void printPage(
      page(
        t('Night audit'),
        `${property.name} · ${format.date(`${audit.day}T00:00:00`)}`,
        summary(audit),
      ),
    ).catch(() => {
      toast({ variant: 'destructive', title: t('It didn’t print. Try again.') });
    });

  return (
    <div className="flex flex-wrap gap-2">
      <ReportDownload
        name="night-audit"
        period={{ from: audit.day, to: audit.day }}
        rows={() => summary(audit)}
      />
      <Button type="button" size="sm" variant="outline" onClick={print}>
        <IconPrinter aria-hidden />
        {t('Print')}
      </Button>
    </div>
  );
};
