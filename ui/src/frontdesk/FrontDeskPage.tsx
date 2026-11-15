import { IconDoor } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GuestName, RowLink, Stay } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { type ActiveProperty, ErrorText, ScopedPage, Section } from '../components/Page.tsx';
import { useAccess } from '../lib/access.tsx';
import { orpc } from '../orpc.ts';
import type { Arrival, Board, Guest } from './board.ts';
import { CheckInSheet } from './CheckInSheet.tsx';
import { CheckOutSheet } from './CheckOutSheet.tsx';
import { Act, RowActions } from './RowActions.tsx';
import { ExtendSheet, MoveSheet } from './StaySheets.tsx';

type Open =
  | { kind: 'checkIn'; row: Arrival }
  | { kind: 'checkOut' | 'move' | 'extend'; row: Guest };

const RoomText = ({ row }: { row: Arrival }) => {
  const { t } = useTranslation('pms');

  return `${row.roomNumber ?? t('No room yet')} · ${row.roomTypeName}`;
};

const COMMON: Column<Arrival>[] = [
  { header: 'Guest', cell: (row) => <GuestName name={row.guestName} /> },
  {
    header: 'Reservation',
    cell: (row) => <RowLink to={`/pms/reservations/${row.id}`}>{row.number}</RowLink>,
  },
  { header: 'Room', cell: (row) => <RoomText row={row} /> },
  { header: 'Dates', cell: (row) => <Stay checkIn={row.checkIn} checkOut={row.checkOut} /> },
];

const List = <T extends Arrival>({
  title,
  rows,
  columns,
  empty,
}: {
  title: string;
  rows: T[];
  columns: Column<T>[];
  empty: string;
}) => (
  <Section title={`${title} (${rows.length})`}>
    <DataList rows={rows} rowKey={(row) => row.id} columns={columns} empty={empty} />
  </Section>
);

type OnOpen = ((open: Open) => void) | null;

const ArrivalActions = ({ row, onOpen }: { row: Arrival; onOpen: (open: Open) => void }) => {
  const { t } = useTranslation('pms');

  return (
    <RowActions>
      <Act onClick={() => onOpen({ kind: 'checkIn', row })}>{t('Check in')}</Act>
    </RowActions>
  );
};

const GuestActions = ({ row, onOpen }: { row: Guest; onOpen: (open: Open) => void }) => {
  const { t } = useTranslation('pms');

  return (
    <RowActions>
      <Act onClick={() => onOpen({ kind: 'move', row })}>{t('Move room')}</Act>
      <Act onClick={() => onOpen({ kind: 'extend', row })}>{t('Extend')}</Act>
      <Act onClick={() => onOpen({ kind: 'checkOut', row })}>{t('Check out')}</Act>
    </RowActions>
  );
};

const arrivingOf = (onOpen: OnOpen): Column<Arrival>[] => [
  ...COMMON,
  { header: 'Actions', cell: (row) => onOpen && <ArrivalActions row={row} onOpen={onOpen} /> },
];

const stayingOf = (onOpen: OnOpen): Column<Guest>[] => [
  ...COMMON,
  { header: 'Actions', cell: (row) => onOpen && <GuestActions row={row} onOpen={onOpen} /> },
];

const BoardLists = ({ board, onOpen }: { board: Board; onOpen: (open: Open) => void }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const manage = can('pms.stay.manage') ? onOpen : null;
  const arriving = arrivingOf(manage);
  const staying = stayingOf(manage);

  return (
    <>
      <List
        title={t('Arrivals')}
        rows={board.arrivals}
        columns={arriving}
        empty={t('No arrivals today')}
      />
      <List
        title={t('Overdue arrivals')}
        rows={board.overdue}
        columns={arriving}
        empty={t('No overdue arrivals')}
      />
      <List
        title={t('In house')}
        rows={board.inHouse}
        columns={staying}
        empty={t('Nobody in house')}
      />
      <List
        title={t('Departures')}
        rows={board.departures}
        columns={staying}
        empty={t('No departures today')}
      />
    </>
  );
};

const FrontDesk = ({ property }: { property: ActiveProperty }) => {
  const { t } = useTranslation('pms');
  const [open, setOpen] = useState<Open | null>(null);
  const board = useQuery(orpc.stay.board.queryOptions({ input: { propertyId: property.id } }));
  const close = () => setOpen(null);

  return (
    <div className="flex flex-col gap-6 p-4">
      <ErrorText error={board.error} />
      {board.isPending && <p className="text-sm text-muted-foreground">{t('Loading…')}</p>}
      {board.data && <BoardLists board={board.data} onOpen={setOpen} />}
      <CheckInSheet
        propertyId={property.id}
        reservation={open?.kind === 'checkIn' ? open.row : null}
        onClose={close}
      />
      <CheckOutSheet guest={open?.kind === 'checkOut' ? open.row : null} onClose={close} />
      <MoveSheet
        propertyId={property.id}
        guest={open?.kind === 'move' ? open.row : null}
        onClose={close}
      />
      <ExtendSheet guest={open?.kind === 'extend' ? open.row : null} onClose={close} />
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
