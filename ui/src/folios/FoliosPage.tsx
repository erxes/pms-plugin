import { IconReceipt } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Input, Switch } from 'erxes-ui';
import { useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Money, RowLink } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { type ActiveProperty, ErrorText, ScopedPage } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { LoadMore, StatusFilter } from '../housekeeping/StatusFilter.tsx';
import type { FolioListed } from '../lib/api.ts';
import { orpc } from '../orpc.ts';

const STATUSES = ['open', 'closed'] as const;

const COLUMNS: Column<FolioListed>[] = [
  { header: 'Folio', cell: (row) => <RowLink to={`/pms/folios/${row.id}`}>{row.number}</RowLink> },
  {
    header: 'Reservation',
    cell: (row) => (
      <RowLink to={`/pms/reservations/${row.reservationId}`}>{row.reservationNumber}</RowLink>
    ),
  },
  { header: 'Customer', cell: (row) => row.customerName },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
  {
    header: 'Charges',
    cell: (row) => <Money amount={row.totals.charges} currency={row.currency} />,
  },
  {
    header: 'Paid',
    cell: (row) => <Money amount={row.totals.paid - row.totals.refunded} currency={row.currency} />,
  },
  {
    header: 'Balance',
    cell: (row) => <Money amount={row.totals.balance} currency={row.currency} />,
  },
];

const Filters = ({
  search,
  onSearch,
  unsettled,
  onUnsettled,
}: {
  search: string;
  onSearch: (search: string) => void;
  unsettled: boolean;
  onUnsettled: (unsettled: boolean) => void;
}) => {
  const { t } = useTranslation('pms');
  const id = useId();

  return (
    <div className="flex flex-wrap items-center gap-4">
      <Input
        className="w-64"
        type="search"
        aria-label={t('Search')}
        placeholder={t('Folio, reservation or contact')}
        value={search}
        onChange={(event) => onSearch(event.target.value)}
      />
      <div className="flex items-center gap-2">
        <Switch id={id} checked={unsettled} onCheckedChange={onUnsettled} />
        <label htmlFor={id} className="text-sm">
          {t('Unsettled only')}
        </label>
      </div>
    </div>
  );
};

const Folios = ({ property }: { property: ActiveProperty }) => {
  const { t } = useTranslation('pms');
  const [search, setSearch] = useState('');
  const [unsettled, setUnsettled] = useState(false);
  const [statuses, setStatuses] = useState<(typeof STATUSES)[number][]>([]);
  const status = statuses.length === 1 ? statuses[0] : undefined;

  const folios = useInfiniteQuery(
    orpc.folio.list.infiniteOptions({
      input: (cursor: string | undefined) => ({
        propertyId: property.id,
        search: search.trim() || undefined,
        unsettled: unsettled || undefined,
        status,
        cursor,
      }),
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = folios.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="flex flex-col gap-3 p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Filters
          search={search}
          onSearch={setSearch}
          unsettled={unsettled}
          onUnsettled={setUnsettled}
        />
        <StatusFilter options={STATUSES} value={statuses} onChange={setStatuses} />
      </div>
      <ErrorText error={folios.error} />
      <DataList
        rows={rows}
        rowKey={(row) => row.id}
        columns={COLUMNS}
        empty={folios.isPending ? t('Loading…') : t('No folios')}
      />
      <LoadMore
        more={folios.hasNextPage}
        loading={folios.isFetchingNextPage}
        onMore={() => void folios.fetchNextPage()}
      />
    </div>
  );
};

export const FoliosPage = () => {
  const { t } = useTranslation('pms');

  return (
    <ScopedPage icon={IconReceipt} crumbs={[{ label: t('Folios') }]}>
      {(property) => <Folios property={property} />}
    </ScopedPage>
  );
};
