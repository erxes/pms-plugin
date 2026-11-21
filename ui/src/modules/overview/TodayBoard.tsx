import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { BookingList, BookingListSkeleton } from '~/components/BookingList.tsx';
import { GuestName, RowLink } from '~/components/Cells.tsx';
import { Group } from '~/components/Figures.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { ReservationListed } from '~/lib/api.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

const List = ({
  rows,
  empty,
  today,
}: {
  rows: ReservationListed[] | undefined;
  empty: string;
  today?: string;
}) =>
  rows ? (
    <BookingList
      rows={rows}
      empty={empty}
      day={today ? 'checkIn' : 'checkOut'}
      renderLead={(row) => <RowLink to={RECORDS.reservation.path(row.id)}>{row.number}</RowLink>}
      renderGuest={(row) => <GuestName name={row.guestName} />}
      late={today ? (row) => row.checkIn < today : undefined}
    />
  ) : (
    <BookingListSkeleton />
  );

/** Who arrives and who leaves today, the overdue arrivals first. */
export const TodayBoard = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const board = useQuery(orpc.stay.board.queryOptions({ input: { propertyId } }));

  if (board.error) return <ErrorText error={board.error} />;

  const { data } = board;

  return (
    <div className="grid gap-4 lg:grid-cols-2">
      <Group title={t('Arrivals')} count={data && data.overdue.length + data.arrivals.length}>
        <List
          rows={data && [...data.overdue, ...data.arrivals]}
          empty={t('No arrivals today')}
          today={data?.today}
        />
      </Group>
      <Group title={t('Departures')} count={data?.departures.length}>
        <List rows={data?.departures} empty={t('No departures today')} />
      </Group>
    </div>
  );
};
