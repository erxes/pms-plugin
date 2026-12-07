import { cn, RecordList, useFormat, useOpenRecord } from 'erxes-ui';
import { type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';
import type { QueueEmpty } from '@/frontdesk/types/board.ts';
import type { ReservationListed } from '~/lib/api.ts';
import { RECORDS } from '~/lib/records.ts';
import { Blank } from '~/components/Blank.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { shownStatus } from '@/reservations/utils/holdStatus.ts';

interface Props<T extends ReservationListed> {
  rows: T[];
  empty: QueueEmpty;
  title?: string;
  day: 'checkIn' | 'checkOut';
  renderGuest: (row: T) => ReactNode;
  renderRoomState?: (row: T) => ReactNode;
  renderBalance?: (row: T) => ReactNode;
  /** Whether the guest was due before today. */
  late?: (row: T) => boolean;
}

const Row = <T extends ReservationListed>({
  row,
  renderGuest,
  renderRoomState,
  renderBalance,
  late,
  day,
}: { row: T } & Pick<
  Props<T>,
  'renderGuest' | 'renderRoomState' | 'renderBalance' | 'late' | 'day'
>) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { open } = useOpenRecord();
  const overdue = late?.(row) ?? false;
  const roomState = renderRoomState?.(row);

  return (
    <div
      className={cn(
        // The number's button stretches over the whole row, so a click anywhere opens the panel.
        'relative grid w-full min-w-0 cursor-pointer grid-cols-2 items-center gap-x-3 gap-y-1 py-2.5',
        renderBalance ? '@lg:grid-cols-6' : '@lg:grid-cols-5',
      )}
    >
      <div className="min-w-0 @lg:col-span-2">
        <div className="min-w-0 text-sm font-semibold wrap-anywhere">{renderGuest(row)}</div>
        <div className="text-xs text-muted-foreground tabular-nums">
          <button
            type="button"
            className="font-medium text-primary-text after:absolute after:inset-0 hover:underline focus-visible:outline-none focus-visible:after:rounded-md focus-visible:after:ring-2 focus-visible:after:ring-ring"
            onClick={() => open({ contentType: RECORDS.reservation.type, contentId: row.id })}
          >
            {row.number}
          </button>
        </div>
      </div>
      <div className="min-w-0 text-xs wrap-anywhere">
        <div className="font-medium">{row.roomNumber ?? t('No room yet')}</div>
        <div className="text-muted-foreground">{row.roomTypeName}</div>
        {roomState && <div className="mt-1">{roomState}</div>}
      </div>
      <div className="min-w-0">
        <StatusBadge status={overdue ? 'overdue' : shownStatus(row)} />
      </div>
      {renderBalance?.(row)}
      <time
        dateTime={row[day]}
        className={cn(
          'min-w-0 text-xs wrap-anywhere tabular-nums @lg:text-right',
          overdue ? 'text-warning-text' : 'text-muted-foreground',
        )}
      >
        {format.date(`${row[day]}T00:00:00`, 'MMM d')}
      </time>
    </div>
  );
};

/** Reservations as compact rows with the date that applies to the current queue. */
export const BookingList = <T extends ReservationListed>({
  rows,
  empty,
  title,
  day,
  renderGuest,
  renderRoomState,
  renderBalance,
  late,
}: Props<T>) => {
  const id = useId();

  if (!rows.length) return <Blank icon={empty.icon} title={empty.title} hint={empty.hint} />;

  return (
    <RecordList.Provider listId={id}>
      <RecordList
        groups={[{ id, label: title ?? '', rows }]}
        rowId={(row) => row.id}
        rowLabel={(row) => row.number}
        grouped={false}
        selectable={false}
        className="@container [&_[data-record-row]]:h-auto [&_[data-record-row]]:hover:bg-muted/50"
        renderRow={(row) => (
          <Row
            row={row}
            day={day}
            renderGuest={renderGuest}
            renderRoomState={renderRoomState}
            renderBalance={renderBalance}
            late={late}
          />
        )}
      />
    </RecordList.Provider>
  );
};

/** Holds the place of a `BookingList` while it loads. */
export const BookingListSkeleton = () => <RecordList.Skeleton rows={3} />;
