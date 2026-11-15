import { IconCalendarEvent, IconPlus } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Button, Input } from 'erxes-ui';
import { useDeferredValue, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GuestName, Money, RowLink, Stay } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { type ActiveProperty, ErrorText, ScopedPage } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { ReservationListed } from '../lib/api.ts';
import { label, nightsBetween } from '../lib/format.ts';
import { orpc } from '../orpc.ts';
import { NewReservationSheet } from './NewReservationSheet.tsx';
import { type ReservationStatus, STATUSES } from './options.ts';

const COLUMNS: Column<ReservationListed>[] = [
  {
    header: 'Number',
    cell: (row) => <RowLink to={`/pms/reservations/${row.id}`}>{row.number}</RowLink>,
  },
  { header: 'Guest', cell: (row) => <GuestName name={row.guestName} /> },
  { header: 'Room type', cell: (row) => row.roomTypeName },
  { header: 'Room', cell: (row) => row.roomNumber ?? '' },
  { header: 'Stay', cell: (row) => <Stay checkIn={row.checkIn} checkOut={row.checkOut} /> },
  { header: 'Nights', cell: (row) => nightsBetween(row.checkIn, row.checkOut) },
  { header: 'Channel', cell: (row) => label(row.channel) },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
  { header: 'Total', cell: (row) => <Money amount={row.totalAmount} currency={row.currency} /> },
];

interface Filters {
  search: string;
  status: ReservationStatus | null;
  arrivingOn: string;
}

const useReservations = (propertyId: string, filters: Filters) =>
  useInfiniteQuery(
    orpc.reservation.list.infiniteOptions({
      input: (cursor: string | undefined) => ({
        propertyId,
        cursor,
        search: filters.search || undefined,
        statuses: filters.status ? [filters.status] : undefined,
        arrivingOn: filters.arrivingOn || undefined,
      }),
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

const FilterBar = ({
  filters,
  onChange,
}: {
  filters: Filters;
  onChange: (filters: Filters) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex flex-wrap items-center gap-2">
      <Input
        className="w-64"
        type="search"
        aria-label={t('Search')}
        placeholder={t('Number, guest or contact')}
        value={filters.search}
        onChange={(event) => onChange({ ...filters, search: event.target.value })}
      />
      <Button
        variant={filters.status ? 'outline' : 'default'}
        onClick={() => onChange({ ...filters, status: null })}
      >
        {t('All')}
      </Button>
      {STATUSES.map((status) => (
        <Button
          key={status}
          variant={filters.status === status ? 'default' : 'outline'}
          onClick={() => onChange({ ...filters, status })}
        >
          {t(label(status))}
        </Button>
      ))}
      <label className="flex items-center gap-2 text-sm text-muted-foreground">
        {t('Arriving on')}
        <Input
          className="w-40"
          type="date"
          value={filters.arrivingOn}
          onChange={(event) => onChange({ ...filters, arrivingOn: event.target.value })}
        />
      </label>
    </div>
  );
};

const ReservationList = ({ property }: { property: ActiveProperty }) => {
  const { t } = useTranslation('pms');
  const [filters, setFilters] = useState<Filters>({ search: '', status: null, arrivingOn: '' });
  const deferred = useDeferredValue(filters);

  const { data, error, isPending, hasNextPage, fetchNextPage, isFetchingNextPage } =
    useReservations(property.id, deferred);

  const rows = data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <div className="flex flex-col gap-3 p-4">
      <FilterBar filters={filters} onChange={setFilters} />
      <ErrorText error={error} />
      <DataList
        rows={rows}
        rowKey={(row) => row.id}
        columns={COLUMNS}
        empty={isPending ? t('Loading…') : t('No reservations found')}
      />
      {hasNextPage && (
        <div>
          <Button
            variant="outline"
            disabled={isFetchingNextPage}
            onClick={() => void fetchNextPage()}
          >
            {t('Load more')}
          </Button>
        </div>
      )}
    </div>
  );
};

export const ReservationsPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const [creating, setCreating] = useState(false);

  const newButton = () =>
    can('pms.reservation.manage') && (
      <Button onClick={() => setCreating(true)}>
        <IconPlus />
        {t('New reservation')}
      </Button>
    );

  return (
    <ScopedPage
      icon={IconCalendarEvent}
      crumbs={[{ label: t('Reservations') }]}
      actions={newButton}
    >
      {(property) => (
        <>
          <ReservationList key={property.id} property={property} />
          <NewReservationSheet
            property={property}
            open={creating}
            onClose={() => setCreating(false)}
          />
        </>
      )}
    </ScopedPage>
  );
};
