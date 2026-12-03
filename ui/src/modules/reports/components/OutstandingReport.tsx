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

const COLUMNS: Column<FolioListed>[] = [
  {
    header: 'Folio',
    cell: (row) => (
      <Link className="underline" to={`/pms/folios/${row.id}`}>
        {row.number}
      </Link>
    ),
  },
  {
    header: 'Created',
    size: 180,
    cell: (row) => <DateTimeText propertyId={row.propertyId} value={row.createdAt} />,
  },
  {
    header: 'Balance',
    align: 'end',
    cell: (row) => <Money amount={row.totals.balance} currency={row.currency} />,
  },
];

export const OutstandingReport = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');

  const folios = useInfiniteQuery(
    orpc.folio.list.infiniteOptions({
      input: (cursor: string | undefined) => ({
        propertyId,
        status: 'open',
        unsettled: true,
        oldestFirst: true,
        cursor,
      }),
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
