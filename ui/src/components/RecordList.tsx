import { type Icon, IconExternalLink } from '@tabler/icons-react';
import {
  Combobox,
  Command,
  Empty,
  ListFilterEmpty,
  Popover,
  RecordTable,
  type RecordTableColumnDef,
  RecordTableInlineCell,
} from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorText } from './Page.tsx';
import { StatusBadge } from './StatusBadge.tsx';

export const CursorTable = <T extends { id: string }>({
  tableId,
  columns,
  rows,
  loading,
  error,
  hasNextPage = false,
  fetchNextPage,
  records,
  empty,
}: {
  tableId: string;
  columns: RecordTableColumnDef<T>[];
  rows: T[];
  loading: boolean;
  error: { message: string } | null;
  hasNextPage?: boolean;
  fetchNextPage?: () => void;
  records: string;
  empty: ReactNode;
}) => {
  // A failed first page has nothing to show. A failed later page keeps the rows already here.
  if (error && !rows.length) return <ErrorText error={error} />;

  return (
    <RecordTable.Provider
      columns={columns}
      data={rows}
      stickyColumns={['more', 'name']}
      className="m-3"
      tableId={tableId}
    >
      <RecordTable.CursorProvider dataLength={rows.length} hasNextPage={hasNextPage}>
        <RecordTable>
          <RecordTable.Header />
          <RecordTable.Body>
            {loading ? <RecordTable.RowSkeleton rows={8} /> : <RecordTable.RowList />}
            {fetchNextPage && <RecordTable.CursorForwardSkeleton handleFetchMore={fetchNextPage} />}
          </RecordTable.Body>
        </RecordTable>
      </RecordTable.CursorProvider>
      {error && <ErrorText error={error} />}
      {!loading && rows.length === 0 && (
        <ListFilterEmpty
          records={records}
          fallback={
            <Empty className="absolute inset-x-0 top-1/4">
              <Empty.Header>
                <Empty.Title>{empty}</Empty.Title>
              </Empty.Header>
            </Empty>
          }
        />
      )}
    </RecordTable.Provider>
  );
};

export const NameCell = ({ children, onOpen }: { children: ReactNode; onOpen: () => void }) => (
  <RecordTableInlineCell>
    <RecordTableInlineCell.Anchor onClick={onOpen}>
      <span className="flex min-w-0 gap-1.5 truncate">{children}</span>
    </RecordTableInlineCell.Anchor>
  </RecordTableInlineCell>
);

export const TextCell = ({ children, align }: { children: ReactNode; align?: 'end' }) => (
  <RecordTableInlineCell className={align === 'end' ? 'justify-end' : undefined}>
    <span className={align === 'end' ? 'truncate tabular-nums' : 'truncate'}>{children}</span>
  </RecordTableInlineCell>
);

export const StatusCell = ({ status }: { status: string }) => (
  <RecordTableInlineCell>
    <StatusBadge status={status} />
  </RecordTableInlineCell>
);

const MoreCell = ({ onOpen }: { onOpen: () => void }) => {
  const { t } = useTranslation('pms');

  return (
    <Popover>
      <Popover.Trigger render={<RecordTable.MoreButton className="h-full w-full" />} />
      <Combobox.Content>
        <Command shouldFilter={false}>
          <Command.List>
            <Command.Item value="open" onSelect={onOpen}>
              <IconExternalLink /> {t('Open')}
            </Command.Item>
          </Command.List>
        </Command>
      </Combobox.Content>
    </Popover>
  );
};

export const moreColumn = <T extends { id: string }>(
  onOpen: (id: string) => void,
): RecordTableColumnDef<T> => ({
  id: 'more',
  header: () => <RecordTable.ColumnSelector />,
  cell: ({ row }) => <MoreCell onOpen={() => onOpen(row.original.id)} />,
  size: 33,
});

export const column = <T extends object>(
  id: string,
  label: string,
  icon: Icon,
  size: number,
  cell: (row: T) => ReactNode,
): RecordTableColumnDef<T> => ({
  id,
  header: () => <RecordTable.InlineHead icon={icon} label={label} />,
  size,
  cell: ({ row }) => cell(row.original),
});
