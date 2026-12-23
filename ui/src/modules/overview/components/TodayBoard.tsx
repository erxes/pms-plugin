import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  BookingList,
  BookingListSkeleton,
} from '~/modules/reservations/components/BookingList.tsx';
import { ARRIVALS, DEPARTURES, OVERDUE } from '@/frontdesk/constants/queues.ts';
import type { Board } from '@/frontdesk/types/board.ts';
import { GuestName } from '~/components/Cells.tsx';
import { Section, withCount } from '~/components/Section.tsx';
import { NoteMark } from '~/components/NoteMark.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { propertySearch } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';

const PREVIEW_ROWS = 3;

const QueuePreview = ({
  rows,
  queue,
  propertyId,
  today,
}: {
  rows: Board['arrivals'] | undefined;
  queue: typeof ARRIVALS | typeof DEPARTURES | typeof OVERDUE;
  propertyId: string;
  today?: string;
}) => {
  const { t } = useTranslation('pms');

  return (
    <Section
      title={withCount(t(queue.name), rows?.length)}
      actions={
        rows && rows.length > PREVIEW_ROWS ? (
          <Link
            to={`/pms/front-desk${propertySearch(propertyId)}&queue=${queue.key}`}
            aria-label={t('overview-view-queue', 'View queue: {{queue}}', { queue: t(queue.name) })}
            className="shrink-0 text-xs font-medium text-primary-text underline-offset-2 hover:underline"
          >
            {t('overview-view-all', 'View all')}
          </Link>
        ) : null
      }
    >
      {rows?.length ? (
        <BookingList
          rows={rows.slice(0, PREVIEW_ROWS)}
          empty={{ icon: queue.icon, title: t(queue.empty), hint: t(queue.hint) }}
          day={queue.key === 'departures' ? 'checkOut' : 'checkIn'}
          renderGuest={(row) => (
            <>
              <GuestName name={row.guestName} />
              {row.note && <NoteMark mark={row.note} className="ml-1.5 align-text-bottom" />}
            </>
          )}
          late={today ? (row) => row.checkIn < today : undefined}
        />
      ) : rows ? (
        <p className="px-4 py-3 text-sm text-muted-foreground">{t(queue.empty)}</p>
      ) : (
        <BookingListSkeleton />
      )}
    </Section>
  );
};

/**
 * Who arrives and who leaves today. Guests due on an earlier day who never came are their
 * own group above, shown only when there are some, so Arrivals counts today alone.
 */
export const TodayBoard = ({ propertyId }: { propertyId: string }) => {
  const board = useQuery(orpc.stay.board.queryOptions({ input: { propertyId } }));

  if (board.error) return <ErrorText error={board.error} />;

  const { data } = board;

  return (
    <div className="grid items-start gap-4 @4xl:grid-cols-2">
      {data && data.overdue.length > 0 && (
        <div className="min-w-0 @4xl:col-span-2">
          <QueuePreview
            queue={OVERDUE}
            propertyId={propertyId}
            rows={data.overdue}
            today={data.today}
          />
        </div>
      )}
      <QueuePreview queue={ARRIVALS} propertyId={propertyId} rows={data?.arrivals} />
      <QueuePreview queue={DEPARTURES} propertyId={propertyId} rows={data?.departures} />
    </div>
  );
};
