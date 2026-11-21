import { Empty, RecordTable, type RecordTableColumnDef } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { TextCell } from '~/components/RecordList.tsx';

export interface Column<T> {
  header: string;
  align?: 'end';
  cell: (row: T) => ReactNode;
}

const defOf = <T extends object>(column: Column<T>, label: string): RecordTableColumnDef<T> => ({
  id: column.header,
  header: () => (
    <div className={column.align === 'end' ? 'flex justify-end' : undefined}>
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
  capped,
}: {
  columns: Column<T>[];
  rows: T[];
  empty: string;
  rowKey: (row: T) => string;
  capped?: boolean;
}) => {
  const { t } = useTranslation('pms');

  if (!rows.length) {
    return (
      <Empty variant="outline">
        <Empty.Description>{empty}</Empty.Description>
      </Empty>
    );
  }

  return (
    <RecordTable.Provider
      columns={columns.map((column) => defOf(column, t(column.header)))}
      data={rows.map((row) => ({ ...row, id: rowKey(row) }))}
      variant="inset"
    >
      <RecordTable.Scroll className="h-auto" viewportClassName={capped ? 'max-h-96' : undefined}>
        <RecordTable>
          <RecordTable.Header />
          <RecordTable.Body>
            <RecordTable.RowList />
          </RecordTable.Body>
        </RecordTable>
      </RecordTable.Scroll>
    </RecordTable.Provider>
  );
};
