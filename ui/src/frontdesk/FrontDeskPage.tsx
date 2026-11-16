import { IconDoor } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowButton, Stay } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { type ActiveProperty, ErrorText, ScopedPage, Section } from '../components/Page.tsx';
import { RECORDS } from '../lib/records.ts';
import { orpc } from '../orpc.ts';
import { Customer } from '../reservations/ReservationFacts.tsx';
import type { Arrival, Board } from './board.ts';

const RoomText = ({ row }: { row: Arrival }) => {
  const { t } = useTranslation('pms');

  return `${row.roomNumber ?? t('No room yet')} · ${row.roomTypeName}`;
};

const Open = ({ row }: { row: Arrival }) => {
  const { open } = useOpenRecord();

  return (
    <RowButton onClick={() => open({ contentType: RECORDS.reservation.type, contentId: row.id })}>
      {row.number}
    </RowButton>
  );
};

const COLUMNS: Column<Arrival>[] = [
  { header: 'Reservation', cell: (row) => <Open row={row} /> },
  { header: 'Guest', cell: (row) => <Customer id={row.guestId} name={row.guestName} /> },
  { header: 'Room', cell: (row) => <RoomText row={row} /> },
  { header: 'Dates', cell: (row) => <Stay checkIn={row.checkIn} checkOut={row.checkOut} /> },
];

const List = ({ title, rows, empty }: { title: string; rows: Arrival[]; empty: string }) => (
  <Section title={`${title} (${rows.length})`}>
    <DataList rows={rows} rowKey={(row) => row.id} columns={COLUMNS} empty={empty} />
  </Section>
);

const BoardLists = ({ board }: { board: Board }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <List title={t('Arrivals')} rows={board.arrivals} empty={t('No arrivals today')} />
      <List title={t('Overdue arrivals')} rows={board.overdue} empty={t('No overdue arrivals')} />
      <List title={t('In house')} rows={board.inHouse} empty={t('Nobody in house')} />
      <List title={t('Departures')} rows={board.departures} empty={t('No departures today')} />
    </>
  );
};

const FrontDesk = ({ property }: { property: ActiveProperty }) => {
  const { t } = useTranslation('pms');
  const board = useQuery(orpc.stay.board.queryOptions({ input: { propertyId: property.id } }));

  return (
    <div className="flex flex-col gap-6 p-4">
      <ErrorText error={board.error} />
      {board.isPending && <p className="text-sm text-muted-foreground">{t('Loading…')}</p>}
      {board.data && <BoardLists board={board.data} />}
    </div>
  );
};

export const FrontDeskPage = () => {
  const { t } = useTranslation('pms');

  return (
    <ScopedPage icon={IconDoor} crumbs={[{ label: t('Front desk') }]}>
      {(property) => <FrontDesk property={property} />}
    </ScopedPage>
  );
};
