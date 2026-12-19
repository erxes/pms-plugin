import {
  IconAlertTriangle,
  IconDoorEnter,
  IconDoorExit,
  IconUserOff,
  IconUsers,
} from '@tabler/icons-react';
import { Button, cn, useOpenRecord } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Board } from '@/frontdesk/types/board.ts';
import { OtaBadge } from '@/channels/components/OtaBadge.tsx';
import { CustomerName } from '@/guests/components/CustomerName.tsx';
import { useOpenReservationAction } from '@/reservations/hooks/useReservationAction.ts';
import { READY } from '@/rooms/constants/pickers.ts';
import { DayText, Money, RowButton } from '~/components/Cells.tsx';
import { NoteMark } from '~/components/NoteMark.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { RECORDS } from '~/lib/records.ts';

export type DeskBooking = Board['arrivals'][number] | Board['inHouse'][number];

export interface DeskAccess {
  stay: boolean;
  noShow: boolean;
  manage: boolean;
  folio: boolean;
}

const ACTIONS = {
  checkIn: { label: 'Check in', icon: IconDoorEnter, target: 'checkIn' },
  checkOut: { label: 'Check out', icon: IconDoorExit, target: 'checkOut' },
  noShow: { label: 'No-show', icon: IconUserOff, target: 'noShow' },
  guests: { label: 'Open guests', icon: IconUsers, target: 'guests' },
  room: { label: 'Assign room', icon: FIELD_ICONS.room, target: 'room' },
  stay: { label: 'Change stay', icon: FIELD_ICONS.date, target: 'stay' },
} as const;

type DeskAction = (typeof ACTIONS)[keyof typeof ACTIONS];

const arrivalActions = (row: DeskBooking, today: string, access: DeskAccess) => {
  // Check-in is refused once the stay has ended: the guest never came, or arrives on new dates.
  if (row.checkOut <= today) {
    return [access.noShow && ACTIONS.noShow, access.manage && ACTIONS.stay];
  }

  return [
    row.guestId ? access.stay && ACTIONS.checkIn : access.manage && ACTIONS.guests,
    !row.roomId && access.manage && ACTIONS.room,
  ];
};

/** What the desk does next with a booking, most likely first. */
const actionsFor = (row: DeskBooking, today: string, access: DeskAccess): DeskAction[] => {
  if (row.status === 'checked_in') return access.stay ? [ACTIONS.checkOut] : [];

  if (row.status !== 'confirmed' || row.checkIn > today) return [];

  return arrivalActions(row, today, access).filter((action) => action !== false);
};

const Warning = ({ children }: { children: ReactNode }) => (
  <span className="flex items-start gap-1.5 text-xs font-medium text-warning-text">
    <IconAlertTriangle className="mt-px size-3.5 shrink-0" aria-hidden />
    {children}
  </span>
);

const Room = ({ row, arrival }: { row: DeskBooking; arrival: boolean }) => {
  const { t } = useTranslation('pms');
  const unavailable = arrival && row.roomState && !READY.includes(row.roomState);

  return (
    <div className="flex min-w-0 flex-col items-start gap-1 text-xs wrap-anywhere @3xl:col-span-3">
      <span className="font-semibold">
        {row.roomId && row.roomNumber ? `${t('Room')} ${row.roomNumber}` : t('No room yet')}
      </span>
      <span className="text-muted-foreground">{row.roomTypeName}</span>
      {row.roomState && <StatusBadge status={row.roomState} />}
      {unavailable && <Warning>{t('desk-room-not-ready', 'Assigned room isn’t ready')}</Warning>}
    </div>
  );
};

const Timing = ({ row, today, arrival }: { row: DeskBooking; today: string; arrival: boolean }) => {
  const { t } = useTranslation('pms');
  const ended = arrival && row.checkOut <= today;
  const date = arrival ? row.checkIn : row.checkOut;
  const openOrders = 'hasOpenOrders' in row && row.hasOpenOrders;

  return (
    <div className="flex min-w-0 flex-col items-start gap-1 text-xs">
      <span className="text-muted-foreground">{t(arrival ? 'Check-in' : 'Check-out')}</span>
      <time
        dateTime={date}
        className={cn('font-medium tabular-nums', date < today && 'text-warning-text')}
      >
        <DayText value={date} />
      </time>
      {ended && <Warning>{t('desk-arrival-ended', 'Check-in window closed')}</Warning>}
      {openOrders && <Warning>{t('desk-open-orders', 'Open service orders')}</Warning>}
    </div>
  );
};

export const DeskRow = ({
  row,
  today,
  access,
}: {
  row: DeskBooking;
  today: string;
  access: DeskAccess;
}) => {
  const { t } = useTranslation('pms');
  const { open } = useOpenRecord();
  const openAction = useOpenReservationAction();

  const show = (tab?: string) =>
    open({ contentType: RECORDS.reservation.type, contentId: row.id, tab });

  const arrival = row.status === 'confirmed';
  const actions = actionsFor(row, today, access);

  const balance = access.folio && row.balance !== null && row.balance > 0 ? row.balance : null;

  return (
    <div className="grid w-full min-w-0 grid-cols-2 items-start gap-x-3 gap-y-3 px-1 py-3 sm:px-2 @3xl:grid-cols-12 @3xl:items-center @3xl:gap-x-4">
      <div className="flex min-w-0 flex-col items-start gap-1 @3xl:col-span-4">
        {row.guestId ? (
          <span className="min-w-0 font-semibold wrap-anywhere">
            <CustomerName id={row.guestId} name={row.guestName} />
          </span>
        ) : (
          <Warning>{t('No guest yet')}</Warning>
        )}
        {row.groupName && (
          <span className="min-w-0 text-xs text-muted-foreground wrap-anywhere">
            {row.groupName}
          </span>
        )}
        <span className="flex items-center gap-1.5 text-xs text-muted-foreground tabular-nums">
          <RowButton onClick={() => show()}>
            {row.number}
            {row.note && <NoteMark mark={row.note} className="ml-1.5 align-text-bottom" />}
          </RowButton>
        </span>
        {row.ota && <OtaBadge ota={row.ota} reference={row.externalReference} />}
      </div>
      <Room row={row} arrival={arrival && row.checkOut > today} />
      <div className="flex min-w-0 flex-wrap items-start gap-x-4 gap-y-2 @3xl:col-span-3">
        <Timing row={row} today={today} arrival={arrival} />
        {balance !== null && (
          <button
            type="button"
            className="min-w-0 text-start text-xs font-medium tabular-nums hover:underline"
            onClick={() => show('folio')}
          >
            <span className="mb-1 block font-normal text-muted-foreground">{t('Balance due')}</span>
            <Money amount={balance} currency={row.currency} />
          </button>
        )}
      </div>
      {actions.length > 0 && (
        <div className="col-span-2 flex flex-wrap justify-end gap-2 @3xl:col-span-2">
          {actions.map((action) => (
            <Button
              key={action.target}
              size="sm"
              variant="outline"
              className="max-w-full text-start whitespace-normal"
              onClick={() =>
                action.target === 'guests' ? show('guests') : openAction(row.id, action.target)
              }
            >
              <action.icon aria-hidden />
              {t(action.label)}
            </Button>
          ))}
        </div>
      )}
    </div>
  );
};
