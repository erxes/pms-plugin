import { DateTimeText, Money, NOT_AVAILABLE } from '~/components/Cells.tsx';
import type { Column } from '@/reports/types/table.ts';
import { reportAmount } from '@/reports/utils/reportAmount.ts';
import { shareColumn } from './DataList.tsx';
import { Count } from './ReportTables.tsx';

/**
 * The columns a report table is made of, for rows of type `T`: amounts, counts, text and times.
 * Each header is a translation key.
 */
export const columnsFor = <T,>() => ({
  /** An amount, right-aligned, exported in whole currency units. */
  money: (header: string, pick: (row: T) => number, currency: string): Column<T> => ({
    header,
    align: 'end',
    size: 140,
    csv: (row) => reportAmount(pick(row), currency),
    cell: (row) => <Money amount={pick(row)} currency={currency} />,
  }),
  /** A count, right-aligned. */
  count: (header: string, pick: (row: T) => number): Column<T> => ({
    header,
    align: 'end',
    size: 96,
    csv: pick,
    cell: (row) => <Count value={pick(row)} />,
  }),
  /** A text column, such as a name or a reason; an empty one shows a dash. */
  text: (header: string, pick: (row: T) => string | null, size = 180): Column<T> => ({
    header,
    size,
    csv: pick,
    cell: (row) => pick(row) || NOT_AVAILABLE,
  }),
  /** Each row's share of the whole. */
  share: (pick: (row: T) => number, whole: number) => shareColumn<T>(pick, whole),
  /** When something happened, at the hotel's time. */
  time: (header: string, pick: (row: T) => Date | null, propertyId: string): Column<T> => ({
    header,
    size: 160,
    csv: (row) => pick(row)?.toISOString() ?? null,
    cell: (row) => <DateTimeText value={pick(row)} propertyId={propertyId} />,
  }),
});
