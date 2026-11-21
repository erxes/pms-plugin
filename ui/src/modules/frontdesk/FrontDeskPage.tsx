import {
  IconArrowDownLeft,
  IconArrowUpRight,
  IconBed,
  IconClockExclamation,
  IconDoor,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Skeleton, Tabs, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { BookingList } from '~/components/BookingList.tsx';
import { DayText, RowButton } from '~/components/Cells.tsx';
import { reservationAdd } from '@/reservations/ReservationAdd.tsx';
import { type ActiveProperty, ErrorText, ScopedPage } from '~/components/Page.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { Customer } from '@/reservations/ReservationFacts.tsx';
import type { Arrival, Board } from './board.ts';

const Open = ({ row }: { row: Arrival }) => {
  const { open } = useOpenRecord();

  return (
    <RowButton onClick={() => open({ contentType: RECORDS.reservation.type, contentId: row.id })}>
      {row.number}
    </RowButton>
  );
};

const QUEUES = [
  { key: 'arrivals', name: 'Arrivals', empty: 'No arrivals today', icon: IconArrowDownLeft },
  {
    key: 'overdue',
    name: 'Overdue arrivals',
    empty: 'No overdue arrivals',
    icon: IconClockExclamation,
  },
  { key: 'inHouse', name: 'In house', empty: 'Nobody in house', icon: IconBed },
  { key: 'departures', name: 'Departures', empty: 'No departures today', icon: IconArrowUpRight },
] as const;

const DeskBoard = ({ board }: { board: Board }) => {
  const { t } = useTranslation('pms');

  return (
    <Tabs defaultValue={board.overdue.length ? 'overdue' : 'arrivals'} className="min-w-0">
      <div className="overflow-x-auto">
        <Tabs.List variant="underline" aria-label={t('Front desk')}>
          {QUEUES.map(({ key, name, icon: Icon }) => (
            <Tabs.Trigger key={key} value={key}>
              <Icon />
              {t(name)}
              <span className="rounded-full bg-muted px-2 text-xs font-semibold tabular-nums">
                {board[key].length}
              </span>
            </Tabs.Trigger>
          ))}
        </Tabs.List>
      </div>
      {QUEUES.map(({ key, name, empty }) => (
        <Tabs.Content key={key} value={key}>
          <div className="mt-2">
            <BookingList
              rows={board[key]}
              empty={t(empty)}
              title={t(name)}
              day={key === 'arrivals' || key === 'overdue' ? 'checkIn' : 'checkOut'}
              renderLead={(row) => <Open row={row} />}
              renderGuest={(row) => <Customer id={row.guestId} name={row.guestName} />}
              late={key === 'overdue' ? () => true : undefined}
            />
          </div>
        </Tabs.Content>
      ))}
    </Tabs>
  );
};

const FrontDesk = ({ property }: { property: ActiveProperty }) => {
  const board = useQuery(orpc.stay.board.queryOptions({ input: { propertyId: property.id } }));

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-col gap-4 p-4 sm:p-6">
      <ErrorText error={board.error} />
      {board.isPending && <Skeleton className="h-56" />}
      {board.data && (
        <>
          <header>
            <p className="text-sm text-muted-foreground">
              <DayText value={board.data.today} />
            </p>
            <h1 className="mt-1 text-2xl font-semibold tracking-tight">{property.name}</h1>
          </header>
          <DeskBoard board={board.data} />
        </>
      )}
    </div>
  );
};

export const FrontDeskPage = () => {
  const { t } = useTranslation('pms');

  return (
    <ScopedPage icon={IconDoor} crumbs={[{ label: t('Front desk') }]} actions={reservationAdd}>
      {(property) => <FrontDesk key={property.id} property={property} />}
    </ScopedPage>
  );
};
