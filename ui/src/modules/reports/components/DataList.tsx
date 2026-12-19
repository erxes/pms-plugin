import type { Icon } from '@tabler/icons-react';
import { RecordTable } from 'erxes-ui';
import type { RecordTableColumnDef } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { Percent } from '~/components/Cells.tsx';
import { TextCell } from '~/components/RecordList.tsx';
import { shareOf } from '@/reports/utils/totals.ts';
import type { Column } from '@/reports/types/table.ts';
import type { CsvPeriod } from '@/reports/utils/csv.ts';
import { ReportDownload } from './ReportDownload.tsx';

/** Each row's part of `whole` in percent, such as a channel's part of the room revenue. */
export const shareColumn = <T,>(pick: (row: T) => number, whole: number): Column<T> => ({
  header: 'Share',
  align: 'end',
  size: 96,
  csv: (row) => shareOf(pick(row), whole),
  cell: (row) => <Percent value={shareOf(pick(row), whole)} />,
});

/** The id of the total row, which leads the table. */
const TOTAL_ID = 'total';

const TotalLabel = () => useTranslation('pms').t('Total');

const defOf = <T extends object>(
  column: Column<T>,
  label: string,
  first: boolean,
  totalRow: T | undefined,
): RecordTableColumnDef<T> => ({
  id: column.header,
  size: column.size ?? 108,
  header: () => (
    <div
      className={
        column.align === 'end'
          ? 'flex min-w-0 justify-end whitespace-normal text-right'
          : 'min-w-0 whitespace-normal'
      }
    >
      <RecordTable.InlineHead label={label} />
    </div>
  ),
  cell: ({ row }) =>
    row.original === totalRow ? (
      <TextCell align={column.align}>
        <span className="font-semibold">{first ? <TotalLabel /> : column.cell(row.original)}</span>
      </TextCell>
    ) : (
      <TextCell align={column.align}>{column.cell(row.original)}</TextCell>
    ),
});

export const DataList = <T extends object>({
  columns,
  rows,
  total,
  empty,
  rowKey,
  fitHeight,
  exportName,
  exportPeriod,
  exportLabel,
  currency,
  loadRows,
}: {
  columns: Column<T>[];
  rows: T[];
  /** The rows added up, shown first in bold and exported first; its first column says Total. */
  total?: T;
  /** What shows when there are no rows. */
  empty: { icon: Icon; title: string; hint: string };
  rowKey: (row: T) => string;
  fitHeight?: boolean;
  exportName: string;
  exportPeriod?: CsvPeriod;
  exportLabel?: string;
  currency?: string;
  loadRows?: () => Promise<T[]>;
}) => {
  const { t } = useTranslation('pms');

  const totalRow = total && { ...total, id: TOTAL_ID };

  if (!rows.length) {
    return <Blank icon={empty.icon} title={empty.title} hint={empty.hint} />;
  }

  return (
    <>
      <div className="flex shrink-0 justify-end px-3 py-2">
        <ReportDownload
          name={exportName}
          period={exportPeriod}
          label={exportLabel}
          rows={async () => {
            const source = loadRows ? await loadRows() : rows;
            const header = columns.map((column) => t(column.header));

            if (currency) header.push(t('Currency'));

            const totalLine = total
              ? [columns.map((column, index) => (index === 0 ? t('Total') : column.csv(total)))]
              : [];

            return [
              header,
              ...totalLine.map((line) => [...line, ...(currency ? [currency] : [])]),
              ...source.map((row) => [
                ...columns.map((column) => column.csv(row)),
                ...(currency ? [currency] : []),
              ]),
            ];
          }}
        />
      </div>
      <RecordTable.Provider
        columns={columns.map((column, index) =>
          defOf(column, t(column.header), index === 0, totalRow),
        )}
        data={[
          ...(totalRow ? [totalRow] : []),
          ...rows.map((row) => ({ ...row, id: rowKey(row) })),
        ]}
        variant="inset"
        className={fitHeight ? 'min-h-0 flex-initial' : undefined}
      >
        <RecordTable.Scroll className={fitHeight ? undefined : 'h-auto'}>
          <RecordTable>
            <RecordTable.Header />
            <RecordTable.Body>
              <RecordTable.RowList />
            </RecordTable.Body>
          </RecordTable>
        </RecordTable.Scroll>
      </RecordTable.Provider>
    </>
  );
};
