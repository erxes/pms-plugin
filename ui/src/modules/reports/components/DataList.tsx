import type { Icon } from '@tabler/icons-react';
import { RecordTable } from 'erxes-ui';
import type { RecordTableColumnDef } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { TextCell } from '~/components/RecordList.tsx';
import type { Column } from '@/reports/types/table.ts';
import type { CsvPeriod } from '@/reports/utils/csv.ts';
import { ReportDownload } from './ReportDownload.tsx';

const defOf = <T extends object>(column: Column<T>, label: string): RecordTableColumnDef<T> => ({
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
  cell: ({ row }) => <TextCell align={column.align}>{column.cell(row.original)}</TextCell>,
});

export const DataList = <T extends object>({
  columns,
  rows,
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

            return [
              header,
              ...source.map((row) => [
                ...columns.map((column) => column.csv(row)),
                ...(currency ? [currency] : []),
              ]),
            ];
          }}
        />
      </div>
      <RecordTable.Provider
        columns={columns.map((column) => defOf(column, t(column.header)))}
        data={rows.map((row) => ({ ...row, id: rowKey(row) }))}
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
