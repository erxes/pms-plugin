import { Empty, RecordTable, type RecordTableColumnDef } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { TextCell } from './RecordList.tsx';

export interface Column<T> {
  header: string;
  cell: (row: T) => ReactNode;
}

const defOf = <T extends object>(column: Column<T>, header: string): RecordTableColumnDef<T> => ({
  id: column.header,
  header,
  cell: ({ row }) => <TextCell>{column.cell(row.original)}</TextCell>,
});

export const DataList = <T extends object>({
  columns,
  rows,
  empty,
}: {
  columns: Column<T>[];
  rows: T[];
  empty: string;
}) => {
  const { t } = useTranslation('pms');

  if (!rows.length) {
    return (
      <Empty>
        <Empty.Header>
          <Empty.Description>{empty}</Empty.Description>
        </Empty.Header>
      </Empty>
    );
  }

  return (
    <RecordTable.Provider
      columns={columns.map((column) => defOf(column, t(column.header)))}
      data={rows}
    >
      <RecordTable>
        <RecordTable.Header />
        <RecordTable.Body>
          <RecordTable.RowList />
        </RecordTable.Body>
      </RecordTable>
    </RecordTable.Provider>
  );
};
