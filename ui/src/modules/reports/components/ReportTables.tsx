import { cn, useFormat } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Money, Percent } from '~/components/Cells.tsx';
import { Meter } from '~/components/Figures.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { reportAmount } from '@/reports/utils/reportAmount.ts';
import type { Column } from '@/reports/types/table.ts';
import { DataList } from '~/modules/reports/components/DataList.tsx';
import type { Summary } from '@/reports/types/summary.ts';

/** A day of the period, or the period's total, which leads the table. */
export type Row = Summary['total'] & { day: string; isTotal: boolean };

/** The total stands out; a day that sold nothing steps back. */
const Tone = ({ row, children }: { row: Row; children: ReactNode }) => (
  <span
    className={cn(
      row.isTotal && 'font-semibold',
      !row.isTotal && !row.sold && 'text-muted-foreground',
    )}
  >
    {children}
  </span>
);

export const Count = ({ value }: { value: number }) => useFormat().number(value);

/** A count in a day table, toned like its row. */
export const countCell =
  <T extends Row>(pick: (row: T) => number) =>
  (row: T) => (
    <Tone row={row}>
      <Count value={pick(row)} />
    </Tone>
  );

const DayCell = ({ row }: { row: Row }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  return row.isTotal ? t('Total') : format.date(`${row.day}T00:00:00`);
};

const AvailableCell = ({ row }: { row: Row }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <Count value={row.available} />
      {row.outOfOrder > 0 && (
        <span className="ml-1 text-xs font-normal text-muted-foreground">
          {`(${t('out-of-order-count', { defaultValue: '{{count}} out of order', count: row.outOfOrder })})`}
        </span>
      )}
    </>
  );
};

const OccupancyCell = ({ value }: { value: number | null }) => (
  <span className="flex items-center justify-end gap-2">
    {value !== null && <Meter percent={value} className="mt-0 w-12" />}
    <span className="w-12 text-end">
      <Percent value={value} />
    </span>
  </span>
);

/** The day table's columns, for the summary's days or the forecast's, which add their own. */
export const columnsOf = <T extends Row>(currency: string, totalLabel: string): Column<T>[] => {
  const money = (pick: (row: T) => number | null) => (row: T) => (
    <Tone row={row}>
      <Money amount={pick(row)} currency={currency} />
    </Tone>
  );

  return [
    {
      header: 'Day',
      csv: (row) => (row.isTotal ? totalLabel : row.day),
      size: 128,
      cell: (row) => (
        <Tone row={row}>
          <DayCell row={row} />
        </Tone>
      ),
    },
    {
      key: 'available',
      header: 'Rooms available',
      csv: (row) => row.available,
      align: 'end',
      size: 144,
      cell: (row) => (
        <Tone row={row}>
          <AvailableCell row={row} />
        </Tone>
      ),
    },
    {
      header: 'Sold',
      csv: (row) => row.sold,
      align: 'end',
      size: 88,
      cell: countCell((row: T) => row.sold),
    },
    {
      header: 'Overstays',
      csv: (row) => row.overstays,
      align: 'end',
      size: 112,
      cell: countCell((row: T) => row.overstays),
    },
    {
      header: 'Occupancy',
      csv: (row) => row.occupancy,
      align: 'end',
      size: 124,
      cell: (row) => (
        <Tone row={row}>
          <OccupancyCell value={row.occupancy} />
        </Tone>
      ),
    },
    {
      header: 'ADR',
      align: 'end',
      size: 124,
      csv: (row) => reportAmount(row.adr, currency),
      cell: money((row) => row.adr),
    },
    {
      header: 'RevPAR',
      align: 'end',
      size: 124,
      csv: (row) => reportAmount(row.revPar, currency),
      cell: money((row) => row.revPar),
    },
    {
      header: 'Room revenue',
      align: 'end',
      size: 132,
      csv: (row) => reportAmount(row.roomRevenue, currency),
      cell: money((row) => row.roomRevenue),
    },
  ];
};

/**
 * Each day's figures in date order, under the period's total, as the forecast lists its
 * nights. The box scrolls, so a long period keeps the page short.
 */
export const DayTable = ({ summary }: { summary: Summary }) => {
  const { t } = useTranslation('pms');
  const days = summary.days.map((day) => ({ ...day, isTotal: false }));
  const rows = days.length ? [{ ...summary.total, day: 'total', isTotal: true }, ...days] : [];

  return (
    <DataList
      rows={rows}
      columns={columnsOf(summary.currency, t('Total'))}
      exportName="daily"
      exportPeriod={{ from: summary.days[0]?.day ?? '', to: summary.days.at(-1)?.day ?? '' }}
      currency={summary.currency}
      empty={{
        icon: FIELD_ICONS.date,
        title: t('report-no-days', 'No days in this period'),
        hint: t('report-no-days-hint', 'Pick a period to see each day’s figures.'),
      }}
      rowKey={(row) => row.day}
      fitHeight
    />
  );
};
