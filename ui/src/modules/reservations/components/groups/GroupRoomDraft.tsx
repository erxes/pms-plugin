import { IconChevronDown } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import type { DayRange } from '~/components/DateRows.tsx';
import type { RoomPlan } from '@/reservations/utils/groupRoomPlan.ts';
import { type GroupQuote, GroupRate } from './GroupRate.tsx';
import { RoomingGuest } from './RoomingGuest.tsx';

export type DraftRoom = RoomPlan & { id: string; children: number };

export const GroupRoomDraft = ({
  room,
  index,
  propertyId,
  dates,
  quote,
  onQuote,
  onOccupancy,
  onRemove,
}: {
  room: DraftRoom;
  index: number;
  propertyId: string;
  dates: DayRange;
  quote?: GroupQuote;
  onQuote: (id: string, quote?: GroupQuote) => void;
  onOccupancy: (id: string, adults: number, children: number) => void;
  onRemove?: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <details
      className="group min-w-0 rounded-md border"
      open={index === 0}
      onInvalidCapture={(event) => {
        event.currentTarget.open = true;
      }}
    >
      <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm">
        <IconChevronDown
          className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
          aria-hidden
        />
        <span className="min-w-0 flex-1">
          <span className="font-semibold">
            {t('group-room-number', 'Room {{number}}', { number: index + 1 })}
          </span>
          <span className="block text-xs text-muted-foreground">
            {quote && <>{quote.roomType} · </>}
            {t('group-room-guests', '{{count}} guests', { count: room.adults + room.children })}
          </span>
        </span>
        {quote && (
          <span className="text-xs font-medium tabular-nums">
            <Money amount={quote.amount} currency={quote.currency} />
          </span>
        )}
      </summary>
      <div className="flex flex-col gap-1 border-t p-2">
        <GroupRate
          prefix={room.id}
          propertyId={propertyId}
          dates={dates}
          room={room}
          onQuote={onQuote}
          onOccupancy={(adults, children) => onOccupancy(room.id, adults, children)}
        />
        <RoomingGuest prefix={room.id} />
        {onRemove && (
          <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
            {t('Remove room')}
          </Button>
        )}
      </div>
    </details>
  );
};
