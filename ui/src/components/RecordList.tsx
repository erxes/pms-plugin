import { type Icon, IconExternalLink, IconInbox } from '@tabler/icons-react';
import {
  Button,
  Combobox,
  Command,
  Empty,
  ListFilterEmpty,
  Popover,
  RecordTable,
  type RecordTableColumnDef,
  RecordTableInlineCell,
  useCurrentRecord,
} from 'erxes-ui';
import { type ComponentType, createContext, type ReactNode, use, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PanelAction } from './Actions.tsx';
import { ErrorText } from './Page.tsx';
import { StatusBadge } from './StatusBadge.tsx';

/** A list with nothing in it yet: what is missing, and one line on where its records come from. */
export interface ListEmpty {
  title: string;
  hint: string;
}

/** What `ListPage` gives its table's empty state: the page's icon and its "New …" action. */
export const ListPageContext = createContext<{
  icon: ComponentType<{ className?: string }>;
  action: ReactNode;
} | null>(null);

const EmptyList = ({ empty }: { empty: ListEmpty }) => {
  const page = use(ListPageContext);
  const PageIcon = page?.icon ?? IconInbox;

  return (
    <Empty className="pointer-events-none absolute inset-x-0 top-10 bottom-0 justify-center">
      <Empty.Header>
        <Empty.Media variant="icon">
          <PageIcon />
        </Empty.Media>
        <Empty.Title>{empty.title}</Empty.Title>
        <Empty.Description className="max-w-80">{empty.hint}</Empty.Description>
      </Empty.Header>
      {page?.action ? (
        <Empty.Content className="pointer-events-auto">{page.action}</Empty.Content>
      ) : null}
    </Empty>
  );
};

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
  minor = [],
  children,
}: {
  tableId: string;
  columns: RecordTableColumnDef<T>[];
  rows: T[];
  loading: boolean;
  error: { message: string } | null;
  hasNextPage?: boolean;
  fetchNextPage?: () => void;
  records?: string;
  empty: ListEmpty;
  /** Columns left out while a record's panel narrows the list, so the ones that matter stay in view. */
  minor?: readonly string[];
  /** What reads the table's selection, such as a bar of bulk actions. */
  children?: ReactNode;
}) => {
  const { t } = useTranslation('pms');
  const narrowed = useCurrentRecord() !== null;

  const shown = narrowed
    ? columns.filter((column) => column.id === undefined || !minor.includes(column.id))
    : columns;

  // A failed first page has nothing to show. A failed later page keeps the rows already here.
  if (error && !rows.length) return <ErrorText error={error} />;

  return (
    <RecordTable.Provider
      columns={shown}
      data={rows}
      stickyColumns={
        columns.some((column) => column.id === 'checkbox')
          ? ['checkbox', 'more', 'name']
          : ['more', 'name']
      }
      className="m-3 flex flex-col pms-list-table"
      tableId={tableId}
    >
      <div className="min-h-0 flex-1">
        <RecordTable.CursorProvider dataLength={rows.length} hasNextPage={hasNextPage}>
          <RecordTable>
            <RecordTable.Header />
            <RecordTable.Body>
              {loading ? <RecordTable.RowSkeleton rows={8} /> : <RecordTable.RowList />}
              {fetchNextPage && !error && (
                <RecordTable.CursorForwardSkeleton handleFetchMore={fetchNextPage} />
              )}
            </RecordTable.Body>
          </RecordTable>
        </RecordTable.CursorProvider>
      </div>
      {error && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 p-2">
          <ErrorText error={error} />
          {hasNextPage && fetchNextPage && (
            <Button size="sm" variant="outline" onClick={fetchNextPage}>
              {t('Retry')}
            </Button>
          )}
        </div>
      )}
      {!loading &&
        rows.length === 0 &&
        (records ? (
          <ListFilterEmpty records={records} fallback={<EmptyList empty={empty} />} />
        ) : (
          <EmptyList empty={empty} />
        ))}
      {children}
    </RecordTable.Provider>
  );
};

export const NameCell = ({ children, onOpen }: { children: ReactNode; onOpen: () => void }) => (
  <RecordTableInlineCell>
    <RecordTableInlineCell.Anchor
      className="h-auto min-w-0 max-w-full whitespace-normal"
      onClick={onOpen}
    >
      <span className="min-w-0 py-0.5 leading-tight wrap-anywhere">{children}</span>
    </RecordTableInlineCell.Anchor>
  </RecordTableInlineCell>
);

export const TextCell = ({ children, align }: { children: ReactNode; align?: 'end' }) => (
  <RecordTableInlineCell
    className={
      align === 'end'
        ? 'h-auto min-h-8 justify-end whitespace-normal'
        : 'h-auto min-h-8 whitespace-normal'
    }
  >
    <span className="min-w-0 py-1.5 leading-tight wrap-anywhere tabular-nums">{children}</span>
  </RecordTableInlineCell>
);

export const StatusCell = ({ status }: { status: string }) => (
  <RecordTableInlineCell>
    <StatusBadge status={status} />
  </RecordTableInlineCell>
);

/** Closes the row menu: an action that opens a confirm takes the menu out of its way. */
const RowMenuClose = createContext<() => void>(() => undefined);

/** A record's actions as row menu items, after Open; the same list the record's panel offers. */
export const RowActionItems = ({ actions }: { actions: PanelAction[] }) => {
  const close = use(RowMenuClose);

  return actions
    .filter((action) => !action.hidden)
    .map(({ label, icon: ActionIcon, onClick, destructive }) => (
      <Command.Item
        key={label}
        value={label}
        variant={destructive ? 'destructive' : undefined}
        onSelect={() => {
          close();
          onClick();
        }}
      >
        <ActionIcon /> {label}
      </Command.Item>
    ));
};

const MoreCell = ({
  id,
  onOpen,
  actions: Actions,
}: {
  id: string;
  onOpen: () => void;
  actions?: ComponentType<{ id: string }>;
}) => {
  const { t } = useTranslation('pms');
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Trigger render={<RecordTable.MoreButton className="h-full w-full" />} />
      <Combobox.Content>
        <Command shouldFilter={false}>
          <Command.List>
            <Command.Item
              value="open"
              onSelect={() => {
                setOpen(false);
                onOpen();
              }}
            >
              <IconExternalLink /> {t('open-record', 'Open')}
            </Command.Item>
            {Actions && open && (
              <RowMenuClose value={() => setOpen(false)}>
                <Actions id={id} />
              </RowMenuClose>
            )}
          </Command.List>
        </Command>
      </Combobox.Content>
    </Popover>
  );
};

/**
 * The row menu: Open, then `actions`, a component rendering `RowActionItems` for the row's
 * record. It mounts only while the menu is open, so a list does not load every row's actions.
 */
export const moreColumn = <T extends { id: string }>(
  onOpen: (id: string) => void,
  actions?: ComponentType<{ id: string }>,
): RecordTableColumnDef<T> => ({
  id: 'more',
  header: () => <RecordTable.ColumnSelector />,
  cell: ({ row }) => (
    <MoreCell id={row.original.id} onOpen={() => onOpen(row.original.id)} actions={actions} />
  ),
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
  header: () => {
    const Icon = icon;

    return (
      <span
        className="@container flex items-center gap-1 py-1 font-sans leading-tight whitespace-normal normal-case"
        title={label}
      >
        <Icon className="hidden size-4 shrink-0 @min-[5rem]:block" aria-hidden />
        <span className="min-w-0 wrap-break-word">{label}</span>
      </span>
    );
  },
  size,
  cell: ({ row }) => cell(row.original),
});
