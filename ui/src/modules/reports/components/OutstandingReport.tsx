import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { DateTimeText, Money } from '~/components/Cells.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { Column } from '@/reports/types/table.ts';
import type { FolioListed } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';
import { DataList } from './DataList.tsx';
import { reportAmount } from '@/reports/utils/reportAmount.ts';

const COLUMNS: Column<FolioListed>[] = [
  {
    header: 'Folio',
    csv: (row) => row.number,
    cell: (row) => (
      <Link className="underline" to={`/pms/folios/${row.id}`}>
        {row.number}
      </Link>
    ),
  },
  {
    header: 'Created',
    csv: (row) => row.createdAt.toISOString(),
    size: 180,
    cell: (row) => <DateTimeText propertyId={row.propertyId} value={row.createdAt} />,
  },
  {
    header: 'Balance',
    csv: (row) => reportAmount(row.totals.balance, row.currency),
    align: 'end',
    cell: (row) => <Money amount={row.totals.balance} currency={row.currency} />,
  },
  { header: 'Currency', csv: (row) => row.currency, cell: (row) => row.currency },
];

const inputOf = (propertyId: string, cursor?: string) => ({
  propertyId,
  status: 'open' as const,
  unsettled: true,
  oldestFirst: true,
  cursor,
});

const allFolios = async (propertyId: string) => {
  const rows: FolioListed[] = [];
  let cursor: string | undefined;

  do {
    const { items, nextCursor } = await orpc.folio.list.call(inputOf(propertyId, cursor));
    rows.push(...items);
    cursor = nextCursor ?? undefined;
  } while (cursor);

  return rows;
};

export const OutstandingReport = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');

  const folios = useInfiniteQuery(
    orpc.folio.list.infiniteOptions({
      input: (cursor: string | undefined) => inputOf(propertyId, cursor),
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  return (
    <>
      <ErrorText error={folios.error} />
      {folios.isPending && <Skeleton className="h-24" />}
      {folios.data && (
        <DataList
          rows={folios.data.pages.flatMap((page) => page.items)}
          columns={COLUMNS}
          exportName="outstanding-folios"
          loadRows={() => allFolios(propertyId)}
          empty={{
            icon: FIELD_ICONS.folio,
            title: t('No outstanding balances'),
            hint: t('Unsettled folios appear here, oldest first.'),
          }}
          rowKey={(row) => row.id}
        />
      )}
      {folios.hasNextPage && (
        <Button
          variant="outline"
          disabled={folios.isFetchingNextPage}
          onClick={() => void folios.fetchNextPage()}
        >
          {t('Show more')}
        </Button>
      )}
    </>
  );
};
