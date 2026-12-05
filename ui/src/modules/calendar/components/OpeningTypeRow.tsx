import { IconTrash } from '@tabler/icons-react';
import { amountStep, Button, Input, Textarea } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { useOpeningRooms } from '@/calendar/hooks/useOpeningRooms.ts';
import type { OpeningGroup } from '@/calendar/utils/openingInventory.ts';
import { useRoomNumberIssue } from '@/rooms/components/RoomNumbersField.tsx';

interface RowProps {
  group: OpeningGroup;
  currency?: string;
  change: ReturnType<typeof useOpeningRooms>['change'];
  onRemove?: () => void;
}

export const OpeningTypeRow = ({ group, currency, change, onRemove }: RowProps) => {
  const { t } = useTranslation('pms');
  const numberIssue = useRoomNumberIssue(group.parsed);

  const issue = group.overlap
    ? t('opening-overlap', 'Room {{number}} belongs to two types.', { number: group.overlap })
    : numberIssue;

  return (
    <div className="border-b px-4 py-3">
      <div className="flex flex-wrap items-end gap-3">
        <label className="min-w-32 flex-1 space-y-1.5 text-xs text-muted-foreground">
          <span>{t('Room type')}</span>
          <Input
            required
            variant="bordered"
            name="roomType"
            maxLength={200}
            value={group.name}
            aria-invalid={group.repeatedName}
            onChange={(event) => change(group.id, { name: event.target.value })}
          />
        </label>
        <label className="min-w-40 flex-2 space-y-1.5 text-xs text-muted-foreground">
          <span>{t('Room numbers')}</span>
          <Textarea
            required
            rows={1}
            className="min-h-7 max-h-24 resize-y"
            name="roomNumbers"
            placeholder="101–180, 201–220"
            value={group.entry}
            aria-invalid={Boolean(issue)}
            onChange={(event) => change(group.id, { entry: event.target.value })}
          />
        </label>
        {currency && (
          <label className="min-w-28 flex-1 space-y-1.5 text-xs text-muted-foreground">
            <span>
              {t('Per night')} · {currency}
            </span>
            <Input
              variant="bordered"
              name="nightly"
              type="number"
              min={0}
              step={amountStep(currency)}
              value={group.nightly}
              onChange={(event) => change(group.id, { nightly: event.target.value })}
            />
          </label>
        )}
        <div className="flex h-9 min-w-24 items-center justify-end gap-1 text-xs font-medium tabular-nums">
          {t('opening-room-count', '{{count}} rooms', { count: group.rooms.length })}
          {onRemove && (
            <Button
              type="button"
              size="icon"
              variant="ghost"
              onClick={onRemove}
              aria-label={t('opening-remove', 'Remove {{name}} row', {
                name: group.name || t('Room type'),
              })}
            >
              <IconTrash className="size-4" />
            </Button>
          )}
        </div>
      </div>
      {issue && (
        <p role="alert" className="mt-2 text-sm text-destructive-text">
          {issue}
        </p>
      )}
      {group.repeatedName && (
        <p role="alert" className="mt-2 text-sm text-destructive-text">
          {t('opening-repeated-name', 'Use a different room type name.')}
        </p>
      )}
    </div>
  );
};
