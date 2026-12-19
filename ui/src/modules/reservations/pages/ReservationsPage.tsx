import { IconCalendarEvent } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { badgeVariants, type RecordTableColumnDef, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { GuestName, Money, RowButton, Stay } from '~/components/Cells.tsx';
import { AddButton, ListPage, totalOf } from '~/components/ListPage.tsx';
import { column, CursorTable, moreColumn, StatusCell, TextCell } from '~/components/RecordList.tsx';
import { shownStatus } from '@/reservations/utils/holdStatus.ts';
import { useAccess } from '~/lib/access.tsx';
import type { ReservationTagged } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { daysBetween } from '@pms/api/dates';
import { useLabel } from '~/lib/format.ts';
import { usePropertyListParams } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';
import { otaName } from '@/channels/utils/otaNames.ts';
import { useReservationFields } from '@/reservations/hooks/useReservationFields.ts';
import { TagDot } from '@/reservations/components/tags/TagSwatch.tsx';

const TYPE = RECORDS.reservation.type;

const BookingGuest = ({ row }: { row: ReservationTagged }) => {
  const { t } = useTranslation('pms');

  // Most bookings are one person's: only a group or a company is worth a second line.
  const kind = row.groupId
    ? row.companyId
      ? t('booking-company-group', 'Company group')
      : t('Group')
    : row.companyId
      ? t('Company')
      : null;

  return (
    <>
      <GuestName name={row.guestName} />
      {kind && <span className="block text-xs text-muted-foreground">{kind}</span>}
      {row.tags.length > 0 && (
        <span className="mt-1 flex flex-wrap gap-0.5">
          {row.tags.map((tag) => (
            <span
              key={tag.id}
              className={badgeVariants({
                variant: 'secondary',
                size: 'sm',
                className: 'max-w-full',
              })}
              title={tag.name}
            >
              <TagDot color={tag.color} className="size-1.5" />
              <span className="truncate">{tag.name}</span>
            </span>
          ))}
        </span>
      )}
    </>
  );
};

/** Sized to fit beside both sidebars on a 1280px screen; nights and channel give way to a record's panel. */
const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<ReservationTagged>[] => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();
  const col = column<ReservationTagged>;

  return [
    moreColumn<ReservationTagged>(onOpen),
    col('name', t('Number'), FIELD_ICONS.number, 84, (row) => (
      <TextCell>
        <RowButton onClick={() => onOpen(row.id)}>{row.number}</RowButton>
      </TextCell>
    )),
    col('guest', t('Guest'), FIELD_ICONS.guests, 120, (row) => (
      <TextCell>
        <BookingGuest row={row} />
      </TextCell>
    )),
    col('room', t('Room'), FIELD_ICONS.room, 84, (row) => (
      <TextCell>
        {row.roomNumber ?? t('Unassigned')}
        <span className="block text-xs text-muted-foreground">{row.roomTypeName}</span>
      </TextCell>
    )),
    col('stay', t('Stay'), FIELD_ICONS.date, 100, (row) => (
      <TextCell>
        <Stay checkIn={row.checkIn} checkOut={row.checkOut} />
      </TextCell>
    )),
    col('nights', t('Nights'), FIELD_ICONS.date, 40, (row) => (
      <TextCell align="end">{daysBetween(row.checkIn, row.checkOut)}</TextCell>
    )),
    col('channel', t('Channel'), FIELD_ICONS.type, 70, (row) => (
      <TextCell>{row.ota ? otaName(row.ota) : valueName(row.channel)}</TextCell>
    )),
    col('status', t('Status'), FIELD_ICONS.status, 130, (row) => (
      <StatusCell status={shownStatus(row)} />
    )),
    col('total', t('Total'), FIELD_ICONS.amount, 100, (row) => (
      <TextCell align="end">
        <Money amount={row.totalAmount} currency={row.currency} />
      </TextCell>
    )),
  ];
};

export const ReservationsPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();
  const { filters, ready, scopeError } = usePropertyListParams();

  const reservations = useInfiniteQuery(
    orpc.reservation.list.infiniteOptions({
      input: (cursor: string | undefined) => ({ ...filters, cursor }),
      enabled: ready,
      initialPageParam: undefined,
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const rows = reservations.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <ListPage
      icon={IconCalendarEvent}
      title={t('Reservations')}
      allLabel={t('All reservations')}
      recordType={TYPE}
      id="pms-reservations"
      fields={useReservationFields(filters.propertyId, ready)}
      tags={orpc.reservation.listTags.queryOptions({ input: {} })}
      count={totalOf(reservations.data)}
      action={
        can('pms.reservation.manage') && (
          <AddButton recordType={TYPE}>{t('New reservation')}</AddButton>
        )
      }
    >
      <CursorTable
        tableId="pms_reservations"
        columns={useColumns((id) => open({ contentType: TYPE, contentId: id }))}
        rows={rows}
        loading={reservations.isPending}
        error={scopeError ?? reservations.error}
        hasNextPage={reservations.hasNextPage}
        fetchNextPage={() => void reservations.fetchNextPage()}
        records={t('records-reservations', 'reservations')}
        minor={['nights', 'channel']}
        empty={{
          title: t('no-reservations', 'No reservations yet'),
          hint: t(
            'no-reservations-hint',
            'Book the first stay here, or let your website send bookings.',
          ),
        }}
      />
    </ListPage>
  );
};
