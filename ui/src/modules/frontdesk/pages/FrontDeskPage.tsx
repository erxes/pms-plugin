import {
  IconArrowDownLeft,
  IconArrowUpRight,
  IconBed,
  IconClockExclamation,
  IconDoor,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { PageSubHeader, Skeleton, Tabs } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { BookingList } from '~/modules/reservations/components/BookingList.tsx';
import { DayText } from '~/components/Cells.tsx';
import { reservationAdd } from '@/reservations/components/booking/ReservationAdd.tsx';
import { type ActiveProperty, ErrorText, PageContent, ScopedPage } from '~/components/Page.tsx';
import { useProperty } from '~/lib/property.tsx';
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

const DeskBoard = ({ board }: { board: Board }) => {
  const { t } = useTranslation('pms');

  return (
    <Tabs defaultValue={board.overdue.length ? 'overdue' : 'arrivals'} className="min-w-0">
      <PageSubHeader variant="flush" className="overflow-x-auto">
        <Tabs.List variant="flush" aria-label={t('Front desk')}>
          {QUEUES.map(({ key, name, icon: Icon }) => (
            <Tabs.Trigger key={key} value={key}>
              <Icon className="size-4" aria-hidden />
              {t(name)}
              <span className="rounded-full bg-muted px-2 text-xs font-semibold tabular-nums">
                {board[key].length}
              </span>
            </Tabs.Trigger>
          ))}
        </Tabs.List>
      </PageSubHeader>
      {QUEUES.map(({ key, name, empty }) => (
        <Tabs.Content key={key} value={key}>
          <div className="mt-2">
            <BookingList
              rows={board[key]}
              empty={t(empty)}
              title={t(name)}
              day={key === 'arrivals' || key === 'overdue' ? 'checkIn' : 'checkOut'}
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
