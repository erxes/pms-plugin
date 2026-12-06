import { IconChevronDown } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import type { DayRange } from '~/components/DateRows.tsx';
import { RowInput } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { DraftLine, GroupQuote, LineChange } from '@/reservations/types/groups.ts';
import { count } from '@/reservations/utils/bookingValues.ts';
import { RoomSelect } from '@/rooms/components/RoomSelect.tsx';
import type { Picked } from '@/rooms/utils/roomChoices.ts';
import { GroupRate } from './GroupRate.tsx';

/** How many rooms a line may take, and how many of its type are free for it. */
export type LineRooms = { max: number; free?: number };

const Quantity = ({
  line,
  rooms,
  onChange,
}: {
  line: DraftLine;
  rooms: LineRooms;
  onChange: (quantity: number) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <RowInput
      label={t('Rooms')}
      icon={FIELD_ICONS.room}
      name={`${line.id}quantity`}
      type="number"
      min={1}
      max={rooms.max}
      required
      // Empty while staff retype it; the form names a line without rooms before it saves.
      value={line.quantity || ''}
      onChange={(event) => onChange(count(event.target.value, 0))}
      hint={
        rooms.free === undefined
          ? undefined
          : t('group-line-free', '{{count}} free for these dates', { count: rooms.free })
      }
    />
  );
};

/** The room a one-room line names, among the rooms its type has free and no other line took. */
const LineRoom = ({
  line,
  quote,
  propertyId,
  dates,
  picked,
  onChange,
}: {
  line: DraftLine;
  quote: GroupQuote;
  propertyId: string;
  dates: DayRange;
  picked: Picked[];
  onChange: (id: string, change: LineChange) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <RoomSelect
      key={quote.roomTypeId}
      name={`${line.id}roomId`}
      label={t('Room')}
      propertyId={propertyId}
      roomTypeId={quote.roomTypeId}
      defaultValue={line.roomId ?? undefined}
      noneLabel={t('Assign later')}
      stay={{ checkIn: dates.from, checkOut: dates.to }}
      picked={picked}
      onChange={(roomId) => onChange(line.id, { roomId, roomTypeId: quote.roomTypeId })}
    />
  );
};

/** A line folded: its type and rooms, the guests per room and its price. */
const LineSummary = ({ line, quote }: { line: DraftLine; quote?: GroupQuote }) => {
  const { t } = useTranslation('pms');

  return (
    <summary className="flex cursor-pointer list-none items-center gap-2 px-3 py-2 text-sm">
      <IconChevronDown
        className="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
        aria-hidden
      />
      <span className="min-w-0 flex-1">
        <span className="font-semibold">
          {t('group-line-title', '{{roomType}} × {{count}}', {
            roomType: quote?.roomType ?? t('Room type'),
            count: line.quantity,
          })}
        </span>
        <span className="block text-xs text-muted-foreground">
          {t('group-line-guests', '{{count}} guests per room', {
            count: line.adults + line.children,
          })}
        </span>
      </span>
      {quote && (
        <span className="text-xs font-medium tabular-nums">
          <Money amount={quote.amount * line.quantity} currency={quote.currency} />
        </span>
      )}
    </summary>
  );
};

export const GroupRoomDraft = ({
  line,
  index,
  rooms,
  taken,
  picked,
  propertyId,
  dates,
  quote,
  onQuote,
  onChange,
  onRemove,
}: {
  line: DraftLine;
  index: number;
  rooms: LineRooms;
  /** Rooms of each type the other lines take. */
  taken: Record<string, number>;
  /** Rooms the other lines name. */
  picked: Picked[];
  propertyId: string;
  dates: DayRange;
  quote?: GroupQuote;
  onQuote: (id: string, quote?: GroupQuote) => void;
  onChange: (id: string, change: LineChange) => void;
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
      <LineSummary line={line} quote={quote} />
      <div className="flex flex-col gap-1 border-t p-2">
        <GroupRate
          prefix={line.id}
          propertyId={propertyId}
          dates={dates}
          room={line}
          taken={taken}
          shownTypeId={quote?.roomTypeId}
          onQuote={onQuote}
          onOccupancy={(adults, children) => onChange(line.id, { adults, children })}
        />
        <Quantity
          line={line}
          rooms={rooms}
          onChange={(quantity) => onChange(line.id, { quantity })}
        />
        {line.quantity === 1 && quote && (
          <LineRoom
            line={line}
            quote={quote}
            propertyId={propertyId}
            dates={dates}
            picked={picked}
            onChange={onChange}
          />
        )}
        {onRemove && (
          <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
            {t('Remove room type')}
          </Button>
        )}
      </div>
    </details>
  );
};
