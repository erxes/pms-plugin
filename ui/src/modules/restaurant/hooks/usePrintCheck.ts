import { printPage } from '~/lib/printPage.ts';
import { TZDate } from '@date-fns/tz';
import { toast, useFormat } from 'erxes-ui';
import { useMoneyText } from '~/lib/money.ts';
import { useTranslation } from 'react-i18next';
import type { CheckLine, CheckRecord } from '@/restaurant/types.ts';
import { escapeHtml } from '~/lib/html.ts';
import { rowsHtml, slipHtml } from '@/restaurant/utils/print.ts';

/** Prints a check as the table's bill, or what was sent as the kitchen's ticket. */
export const usePrintCheck = () => {
  const { t } = useTranslation('pms');
  const money = useMoneyText();
  const format = useFormat();

  const timeOf = (at: Date, timezone: string) =>
    format.dateTime(new TZDate(at.getTime(), timezone));

  const print = (html: string) =>
    void printPage(html).catch(() => {
      toast({ variant: 'destructive', title: t('It didn’t print. Try again.') });
    });

  const where = (check: Pick<CheckRecord, 'tableName' | 'number'>) =>
    check.tableName ? t('Table {{table}}', { table: check.tableName }) : check.number;

  const bill = (check: CheckRecord) => {
    const amount = (value: number) => money(value, check.currency);

    const totals = [
      { label: t('Subtotal'), value: amount(check.subtotal) },
      ...(check.discount
        ? [
            {
              label: t('Discount'),
              value: `−${amount(check.discount)}`,
              note: check.discountReason,
            },
          ]
        : []),
      ...(check.tax ? [{ label: t('Tax'), value: amount(check.tax) }] : []),
      { label: t('To pay'), value: amount(check.due), className: 'total' },
    ];

    print(
      slipHtml(
        check.number,
        `<h1>${escapeHtml(check.outletName)}</h1>` +
          `<div class="center muted">${escapeHtml(check.propertyName)}</div><hr>` +
          `<div>${escapeHtml(where(check))} · ${escapeHtml(check.number)}</div>` +
          `<div class="muted">${escapeHtml(timeOf(new Date(), check.timezone))}</div>` +
          rowsHtml(
            check.lines.map((line) => ({
              label: `${line.quantity} × ${line.name}`,
              value: amount(line.quantity * line.unitPrice),
            })),
          ) +
          rowsHtml(totals) +
          `<hr><div class="center">${escapeHtml(t('Thank you!'))}</div>`,
      ),
    );
  };

  const kitchen = (
    check: Pick<CheckRecord, 'tableName' | 'number' | 'covers' | 'timezone'>,
    lines: CheckLine[],
  ) =>
    print(
      slipHtml(
        check.number,
        `<div class="big">${escapeHtml(where(check))}</div>` +
          `<div>${escapeHtml(check.number)}${
            check.covers ? ` · ${escapeHtml(t('{{count}} covers', { count: check.covers }))}` : ''
          }</div>` +
          `<div class="muted">${escapeHtml(timeOf(new Date(), check.timezone))}</div><hr>` +
          rowsHtml(
            lines.map((line) => ({
              label: line.name,
              value: `× ${line.quantity}`,
              note: line.note,
              className: 'big',
            })),
          ),
      ),
    );

  return { bill, kitchen };
};
