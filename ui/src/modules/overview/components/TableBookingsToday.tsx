import { TZDate } from '@date-fns/tz';
import { useQuery } from '@tanstack/react-query';
import { Skeleton, useFormat, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { GuestName } from '~/components/Cells.tsx';
import { Section, SectionLink, withCount } from '~/components/Section.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { hotelDay } from '~/lib/format.ts';
import { propertySearch } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { momentOf } from '@/restaurant/components/bookings/bookingTime.ts';
import { REFRESH_MS } from '@/restaurant/hooks/useBookings.ts';
import type { TableBooking } from '@/restaurant/types.ts';

/** The bookings reception still expects: not yet seated, finished, cancelled or missed. */
const COMING = ['requested', 'booked', 'seated'] as const;

const PREVIEW_ROWS = 5;

const BookingRow = ({ booking, timezone }: { booking: TableBooking; timezone: string }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { open } = useOpenRecord();
  const startsAt = new TZDate(booking.startsAt.getTime(), timezone);

  return (
    <li>
      <button
        type="button"
        onClick={() => open({ contentType: RECORDS.tableBooking.type, contentId: booking.id })}
        className="flex w-full items-center gap-3 px-4 py-2 text-left text-sm hover:bg-muted/50"
      >
        <time dateTime={booking.startsAt.toISOString()} className="w-12 shrink-0 tabular-nums">
          {format.time(startsAt)}
        </time>
        <span className="min-w-0 flex-1 truncate">
          <GuestName name={booking.guestName} />
          <span className="text-muted-foreground">
            {' · '}
            {t('table-booking-party', {
              defaultValue: '{{count}} guests',
              count: booking.partySize,
            })}
            {' · '}
            {[booking.outletName, booking.tableNames.join(', ')].filter(Boolean).join(' · ')}
          </span>
        </span>
        <StatusBadge status={booking.status} />
      </button>
    </li>
  );
};

/**
 * Today's table bookings at every outlet of the property, so reception sees who comes to eat
 * beside who arrives to stay. Shown only when the property has an outlet.
 */
export const TableBookingsToday = ({
  propertyId,
  timezone,
}: {
  propertyId: string;
  timezone: string;
}) => {
  const { t } = useTranslation('pms');
  const from = momentOf(hotelDay(timezone), '00:00', timezone);
  const to = momentOf(hotelDay(timezone, 1), '00:00', timezone);
  const outlets = useQuery(orpc.outlet.list.queryOptions({ input: { propertyId, active: true } }));

  const bookings = useQuery({
    ...orpc.tableBooking.list.queryOptions({
      input: { propertyId, from, to, statuses: [...COMING] },
    }),
    enabled: Boolean(outlets.data?.length),
    refetchInterval: REFRESH_MS,
  });

  if (!outlets.data?.length) return null;

  if (bookings.error) return <ErrorText error={bookings.error} />;

  const rows = bookings.data;

  return (
    <Section
      title={withCount(t('table-bookings-today', 'Table bookings today'), rows?.length)}
      actions={
        <SectionLink
          to={`/pms/table-bookings${propertySearch(propertyId)}`}
          label={t('open-page', 'Open {{page}}', { page: t('Table bookings') })}
        >
          {t('table-bookings-open', 'Bookings')}
        </SectionLink>
      }
    >
      {!rows ? (
        <Skeleton className="m-4 h-16" />
      ) : rows.length ? (
        <ul className="divide-y">
          {rows.slice(0, PREVIEW_ROWS).map((booking) => (
            <BookingRow key={booking.id} booking={booking} timezone={timezone} />
          ))}
        </ul>
      ) : (
        <p className="px-4 py-3 text-sm text-muted-foreground">
          {t('table-bookings-none-today', 'No table bookings today')}
        </p>
      )}
    </Section>
  );
};
