import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { GuestName, RowLink, Stay } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { ErrorText, Section } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import type { ReservationListed } from '../lib/api.ts';
import { orpc } from '../orpc.ts';

const COLUMNS: Column<ReservationListed>[] = [
  {
    header: 'Number',
    cell: (row) => <RowLink to={`/pms/reservations/${row.id}`}>{row.number}</RowLink>,
  },
  { header: 'Guest', cell: (row) => <GuestName name={row.guestName} /> },
  { header: 'Room type', cell: (row) => row.roomTypeName },
  { header: 'Room', cell: (row) => row.roomNumber ?? '' },
  { header: 'Stay', cell: (row) => <Stay checkIn={row.checkIn} checkOut={row.checkOut} /> },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
];

export const TodayBoard = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const board = useQuery(orpc.stay.board.queryOptions({ input: { propertyId } }));
  const empty = board.isPending ? t('Loading…') : t('None');

  return (
    <>
      <ErrorText error={board.error} />
      <Section title={t('Arrivals')}>
        <DataList
          rows={[...(board.data?.overdue ?? []), ...(board.data?.arrivals ?? [])]}
          rowKey={(row) => row.id}
          columns={COLUMNS}
          empty={empty}
        />
      </Section>
      <Section title={t('Departures')}>
        <DataList
          rows={board.data?.departures ?? []}
          rowKey={(row) => row.id}
          columns={COLUMNS}
          empty={empty}
        />
      </Section>
    </>
  );
};
