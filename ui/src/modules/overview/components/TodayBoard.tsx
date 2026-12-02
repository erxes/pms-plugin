import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import {
  BookingList,
  BookingListSkeleton,
} from '~/modules/reservations/components/BookingList.tsx';
import { ARRIVALS, DEPARTURES, OVERDUE } from '@/frontdesk/constants/queues.ts';
import type { QueueEmpty } from '@/frontdesk/types/board.ts';
import { GuestName } from '~/components/Cells.tsx';
import { Group } from '~/components/Figures.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { ReservationListed } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';

const List = ({
  rows,
  empty,
  today,
}: {
  rows: ReservationListed[] | undefined;
  empty: QueueEmpty;
  today?: string;
}) =>
  rows ? (
    <BookingList
      rows={rows}
      empty={empty}
      day={today ? 'checkIn' : 'checkOut'}
      renderGuest={(row) => <GuestName name={row.guestName} />}
      late={today ? (row) => row.checkIn < today : undefined}
    />
  ) : (
    <BookingListSkeleton />
  );

/**
 * Who arrives and who leaves today. Guests due on an earlier day who never came are their
 * own group above, shown only when there are some, so Arrivals counts today alone.
 */
export const TodayBoard = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const board = useQuery(orpc.stay.board.queryOptions({ input: { propertyId } }));

  if (board.error) return <ErrorText error={board.error} />;

  const { data } = board;

  return (
    <div className="grid gap-4 @3xl:grid-cols-2">
      {data && data.overdue.length > 0 && (
        <div className="min-w-0 @3xl:col-span-2">
          <Group title={t(OVERDUE.name)} count={data.overdue.length}>
            <List
              rows={data.overdue}
              empty={{ icon: OVERDUE.icon, title: t(OVERDUE.empty), hint: t(OVERDUE.hint) }}
              today={data.today}
            />
          </Group>
        </div>
      )}
      <Group title={t(ARRIVALS.name)} count={data?.arrivals.length}>
        <List
          rows={data?.arrivals}
          empty={{ icon: ARRIVALS.icon, title: t(ARRIVALS.empty), hint: t(ARRIVALS.hint) }}
          today={data?.today}
        />
      </Group>
      <Group title={t(DEPARTURES.name)} count={data?.departures.length}>
        <List
          rows={data?.departures}
          empty={{ icon: DEPARTURES.icon, title: t(DEPARTURES.empty), hint: t(DEPARTURES.hint) }}
        />
      </Group>
    </div>
  );
};
