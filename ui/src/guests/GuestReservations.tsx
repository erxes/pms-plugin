import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Money, RowLink, Stay } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { ErrorText, Section } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import type { ReservationListed } from '../lib/api.ts';
import { orpc } from '../orpc.ts';

const COLUMNS: Column<ReservationListed>[] = [
  {
    header: 'Reservation',
    cell: (row) => <RowLink to={`/pms/reservations/${row.id}`}>{row.number}</RowLink>,
  },
  { header: 'Stay', cell: (row) => <Stay checkIn={row.checkIn} checkOut={row.checkOut} /> },
  { header: 'Room', cell: (row) => row.roomNumber ?? row.roomTypeName },
  { header: 'Total', cell: (row) => <Money amount={row.totalAmount} currency={row.currency} /> },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
];

export const GuestReservations = ({ customerId }: { customerId: string }) => {
  const { t } = useTranslation('pms');
  const input = { customerId, limit: 50 };
  const reservations = useQuery(orpc.reservation.list.queryOptions({ input }));

  return (
    <Section title={t('Reservations')}>
      <ErrorText error={reservations.error} />
      <DataList
        rows={reservations.data?.items ?? []}
        rowKey={(row) => row.id}
        columns={COLUMNS}
        empty={reservations.isPending ? t('Loading…') : t('No reservations yet')}
      />
    </Section>
  );
};
