import {
  type InfiniteData,
  type QueryKey,
  type UseInfiniteQueryOptions,
  useInfiniteQuery,
  useQueryClient,
} from '@tanstack/react-query';
import { Board, type BoardMove, toast, useFormat } from 'erxes-ui';
import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { useErrorText } from '~/lib/errors.ts';
import { useLabel } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { statusColor } from './StatusBadge.tsx';

type Row = { id: string; status: string };

type Page<R> = { items: R[]; nextCursor: string | null; totalCount?: number };

type Pages<R> = InfiniteData<Page<R>, string | undefined>;

/** One column's rows: the list's query narrowed to one status. */
export type ColumnQuery<R> = UseInfiniteQueryOptions<
  Page<R>,
  Error,
  Pages<R>,
  QueryKey,
  string | undefined
>;

/**
 * What a drop does: the change to save, `'open'` when it needs the record's form (its panel
 * opens instead), or null when the record can't go to that column.
 */
export type BoardDrop = Promise<unknown> | 'open' | null;

const without = <R extends { id: string }>(data: Pages<R> | undefined, id: string) =>
  data && {
    ...data,
    pages: data.pages.map((page) => ({
      ...page,
      items: page.items.filter((item) => item.id !== id),
      totalCount: page.totalCount === undefined ? undefined : page.totalCount - 1,
    })),
  };

const withFirst = <R,>(data: Pages<R> | undefined, row: R) =>
  data && {
    ...data,
    pages: data.pages.map((page, index) =>
      index === 0
        ? {
            ...page,
            items: [row, ...page.items],
            totalCount: page.totalCount === undefined ? undefined : page.totalCount + 1,
          }
        : page,
    ),
  };

const Column = <R extends Row>({
  status,
  query,
  title,
  card: Card,
  onOpen,
}: {
  status: string;
  query: ColumnQuery<R>;
  title: (row: R) => string;
  card: ComponentType<{ row: R }>;
  onOpen: (row: R) => void;
}) => {
  const { t } = useTranslation('pms');
  const label = useLabel();
  const fmt = useFormat();
  const rows = useInfiniteQuery(query);
  const total = rows.data?.pages[0]?.totalCount;

  return (
    <Board.Column
      id={status}
      title={label(status)}
      color={statusColor(status)}
      count={total === undefined ? '·' : fmt.count(total)}
      loading={rows.isPending}
      error={rows.error?.message}
      empty={t('board-empty', 'Nothing here')}
      pages={rows}
    >
      {rows.data?.pages
        .flatMap((page) => page.items)
        .map((row) => (
          <Board.Card key={row.id} id={row.id} title={title(row)} onOpen={() => onOpen(row)}>
            <span className="truncate text-sm font-medium">{title(row)}</span>
            <Card row={row} />
          </Board.Card>
        ))}
    </Board.Column>
  );
};

/**
 * A list as a board, one column per status: drag a card to the next status. The card lands at
 * once; a refused change puts it back.
 */
export const StatusBoard = <R extends Row, S extends R['status']>({
  statuses,
  query,
  title,
  card,
  onOpen,
  onDrop,
}: {
  statuses: readonly S[];
  query: (status: S) => ColumnQuery<R>;
  title: (row: R) => string;
  card: ComponentType<{ row: R }>;
  onOpen: (row: R) => void;
  onDrop: (row: R, to: S) => BoardDrop;
}) => {
  const { t } = useTranslation('pms');
  const label = useLabel();
  const errorText = useErrorText();
  const client = useQueryClient();
  const reload = () => void client.invalidateQueries({ queryKey: orpc.key() });

  const onMove = ({ id, fromColumnId, columnId }: BoardMove) => {
    const from = statuses.find((status) => status === fromColumnId);
    const to = statuses.find((status) => status === columnId);

    if (!from || !to || from === to) return;

    const source = query(from).queryKey;

    const row = client
      .getQueryData<Pages<R>>(source)
      ?.pages.flatMap((page) => page.items)
      .find((item) => item.id === id);

    if (!row) return;

    const drop = onDrop(row, to);

    if (drop === 'open') return onOpen(row);

    if (!drop) {
      toast({
        variant: 'destructive',
        title: t('board-refused', '{{from}} can’t move to {{to}}', {
          from: label(from),
          to: label(to),
        }),
      });

      return;
    }

    client.setQueryData<Pages<R>>(source, (data) => without(data, id));
    client.setQueryData<Pages<R>>(query(to).queryKey, (data) =>
      withFirst(data, { ...row, status: to }),
    );

    drop.then(reload, (error: unknown) => {
      toast({ variant: 'destructive', title: errorText(error) });
      reload();
    });
  };

  return (
    <Board onMove={onMove}>
      {statuses.map((status) => (
        <Column
          key={status}
          status={status}
          query={query(status)}
          title={title}
          card={card}
          onOpen={onOpen}
        />
      ))}
    </Board>
  );
};
