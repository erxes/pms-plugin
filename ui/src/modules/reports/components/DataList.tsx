import type { Icon } from '@tabler/icons-react';
import { cn, RecordTable } from 'erxes-ui';
import type { RecordTableColumnDef } from 'erxes-ui';
import { Fragment, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { TextCell } from '~/components/RecordList.tsx';
import type { Column } from '@/reports/types/table.ts';
import type { CsvPeriod } from '@/reports/utils/csv.ts';
import { ReportDownload } from './ReportDownload.tsx';

/** Expanded rows may be several screens tall. The record table's fixed-height window
 * is for the compact, unexpanded reports. The closed-day query covers at most 366 days. */
const ExpandableRows = <T extends object>({
  rows,
  columns,
  rowKey,
  renderDetail,
}: {
  rows: T[];
  columns: Column<T>[];
  rowKey: (row: T) => string;
  renderDetail: (row: T) => ReactNode;
}) => {
  const headers = RecordTable.useRecordTableState(
    (_state, table) =>
      table
        .getHeaderGroups()
        .at(-1)
        ?.headers.map((head) => head.column.id) ?? [],
  );

  const pinned = RecordTable.useRecordTableState((state) => state.columnPinning.start);
  const byId = new Map(columns.map((column) => [column.header, column]));
  const ordered = headers.flatMap((id) => byId.get(id) ?? []);

  return rows.map((row) => {
    const id = rowKey(row);
    const expanded = renderDetail(row);

    return (
      <Fragment key={id}>
        <RecordTable.Row rowId={id} original={row}>
          {ordered.map((column) => (
            <RecordTable.Cell
              key={column.header}
              columnId={column.header}
              pinned={pinned.includes(column.header)}
            >
              <TextCell align={column.align}>{column.cell(row)}</TextCell>
            </RecordTable.Cell>
          ))}
        </RecordTable.Row>
        {expanded && (
          <tr>
            <td colSpan={ordered.length}>
              <div className="pms-report-detail border-x border-b bg-muted/40 p-4 leading-normal whitespace-normal">
                {expanded}
              </div>
            </td>
          </tr>
        )}
      </Fragment>
    );
  });
};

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
  renderDetail,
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
  renderDetail?: (row: T) => ReactNode;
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
        <RecordTable.Scroll className={cn(!fitHeight && 'h-auto', renderDetail && '@container')}>
          <RecordTable>
            <RecordTable.Header />
            <RecordTable.Body>
              {renderDetail ? (
                <ExpandableRows
                  rows={rows}
                  columns={columns}
                  rowKey={rowKey}
                  renderDetail={renderDetail}
                />
              ) : (
                <RecordTable.RowList />
              )}
            </RecordTable.Body>
          </RecordTable>
        </RecordTable.Scroll>
      </RecordTable.Provider>
    </>
  );
};
