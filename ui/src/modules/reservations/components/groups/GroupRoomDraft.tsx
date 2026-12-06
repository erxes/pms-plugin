import { IconChevronDown } from '@tabler/icons-react';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import type { DayRange } from '~/components/DateRows.tsx';
import { RowInput } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { count } from '@/reservations/utils/bookingValues.ts';
import { MAX_GROUP_ROOMS, type RoomPlan } from '@/reservations/utils/groupRoomPlan.ts';
import { type GroupQuote, GroupRate } from './GroupRate.tsx';

/** One line of the group being booked: `quantity` rooms of one type, rate and occupancy. */
export type DraftLine = RoomPlan & { id: string; children: number };

export type LineChange = Partial<Pick<DraftLine, 'adults' | 'children' | 'quantity'>>;

const Quantity = ({
  line,
  max,
  available,
  onChange,
}: {
  line: DraftLine;
  max: number;
  available?: number;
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
      max={max}
      required
      defaultValue={line.quantity}
      onChange={(event) => onChange(count(event.target.value, 1))}
      hint={
        available === undefined
          ? undefined
          : t('group-line-free', '{{count}} free for these dates', { count: available })
      }
    />
  );
};

export const GroupRoomDraft = ({
  line,
  index,
  others,
  propertyId,
  dates,
  quote,
  onQuote,
  onChange,
  onRemove,
}: {
  line: DraftLine;
  index: number;
  /** Rooms the group's other lines book, which this line's quantity cannot push past the limit. */
  others: number;
  propertyId: string;
  dates: DayRange;
  quote?: GroupQuote;
  onQuote: (id: string, quote?: GroupQuote) => void;
  onChange: (id: string, change: LineChange) => void;
  onRemove?: () => void;
}) => {
  const { t } = useTranslation('pms');
  const max = Math.min(quote?.available ?? MAX_GROUP_ROOMS, MAX_GROUP_ROOMS - others);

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
      <div className="flex flex-col gap-1 border-t p-2">
        <GroupRate
          prefix={line.id}
          propertyId={propertyId}
          dates={dates}
          room={line}
          onQuote={onQuote}
          onOccupancy={(adults, children) => onChange(line.id, { adults, children })}
        />
        <Quantity
          line={line}
          max={max}
          available={quote?.available}
          onChange={(quantity) => onChange(line.id, { quantity })}
        />
        {onRemove && (
          <Button type="button" variant="ghost" size="sm" onClick={onRemove}>
            {t('Remove room type')}
          </Button>
        )}
      </div>
    </details>
  );
};
