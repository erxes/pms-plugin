import {
  IconArrowDownLeft,
  IconArrowUpRight,
  IconBed,
  IconClockExclamation,
  IconDoor,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Input, PageSubHeader, Skeleton, Tabs, useOpenRecord } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { BookingList } from '~/modules/reservations/components/BookingList.tsx';
import { DayText, Money } from '~/components/Cells.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { reservationAdd } from '@/reservations/components/booking/ReservationAdd.tsx';
import { type ActiveProperty, ErrorText, PageContent, ScopedPage } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useProperty } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { Customer } from '@/reservations/components/ReservationFacts.tsx';
import type { Board } from '@/frontdesk/types/board.ts';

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

const matches = (row: Board['arrivals'][number], term: string) =>
  [row.number, row.guestName, row.customerName, row.roomNumber].some((value) =>
    value?.toLowerCase().includes(term),
  );

const DeskBalance = ({ row }: { row: Board['arrivals'][number] }) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();

  return (
    <div className="min-w-0 text-xs">
      {row.balance !== null && row.balance !== 0 && (
        <button
          type="button"
          className="text-start font-medium tabular-nums hover:underline"
          onClick={() =>
            open({ contentType: RECORDS.reservation.type, contentId: row.id, tab: 'folio' })
          }
        >
          <span className="block font-normal text-muted-foreground">{t('Balance')}</span>
          <Money amount={row.balance} currency={row.currency} />
        </button>
      )}
    </div>
  );
};

const DeskBoard = ({ board }: { board: Board }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const [search, setSearch] = useState('');
  const term = search.trim().toLowerCase();
  const canViewFolio = can('pms.folio.view');

  const queues = QUEUES.map((queue) => ({
    ...queue,
    rows: term ? board[queue.key].filter((row) => matches(row, term)) : board[queue.key],
  }));

  return (
    <Tabs defaultValue={board.overdue.length ? 'overdue' : 'arrivals'} className="min-w-0">
      <Input
        className="mb-2 max-w-sm"
        type="search"
        aria-label={t('Search by guest, room or booking number')}
        placeholder={t('Search by guest, room or booking number')}
        value={search}
        onChange={(event) => setSearch(event.target.value)}
      />
      <PageSubHeader variant="flush" className="overflow-x-auto">
        <Tabs.List variant="flush" aria-label={t('Front desk')}>
          {queues.map(({ key, name, icon: Icon, rows }) => (
            <Tabs.Trigger key={key} value={key}>
              <Icon className="size-4" aria-hidden />
              {t(name)}
              <span className="rounded-full bg-muted px-2 text-xs font-semibold tabular-nums">
                {rows.length}
              </span>
            </Tabs.Trigger>
          ))}
        </Tabs.List>
      </PageSubHeader>
      {queues.map(({ key, name, empty, rows }) => (
        <Tabs.Content key={key} value={key}>
          <div className="mt-2">
            <BookingList
              rows={rows}
              empty={t(term ? 'No reservations match your search' : empty)}
              title={t(name)}
              day={key === 'arrivals' || key === 'overdue' ? 'checkIn' : 'checkOut'}
              renderGuest={(row) => <Customer id={row.guestId} name={row.guestName} />}
              renderRoomState={(row) => row.roomState && <StatusBadge status={row.roomState} />}
              renderBalance={canViewFolio ? (row) => <DeskBalance row={row} /> : undefined}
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
    <PageContent>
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
    </PageContent>
  );
};

export const FrontDeskPage = () => {
  const { t } = useTranslation('pms');
  const scope = useProperty();

  return (
    <ScopedPage
      scope={scope}
      icon={IconDoor}
      crumbs={[{ label: t('Front desk') }]}
      actions={scope.property && reservationAdd(scope.property)}
    >
      {(property) => <FrontDesk key={property.id} property={property} />}
    </ScopedPage>
  );
};
