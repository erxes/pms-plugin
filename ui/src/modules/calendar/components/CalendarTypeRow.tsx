import { useTranslation } from 'react-i18next';
import type { CalendarRoomTypeProps } from '@/calendar/types/grid.ts';
import { DayCell } from './CalendarDayCell.tsx';

/** A room type's own row: its name, then how many of its rooms are free each night. */
export const CalendarTypeRow = ({ view, roomType }: CalendarRoomTypeProps) => {
  const { t } = useTranslation('pms');
  const cssVariables: Record<`--${string}`, string> = { '--lanes': '1' };

  const free = new Map(
    view.grid.nights
      .filter((night) => night.roomTypeId === roomType.id)
      .map((night) => [night.night, night.available]),
  );

  return (
    <div className="pms-calendar pms-lanes border-t bg-sidebar" style={cssVariables}>
      <div className="pms-label sticky left-0 z-20 flex min-w-0 items-center justify-between gap-2 border-r bg-sidebar px-3">
        <span className="py-1 text-sm font-semibold wrap-anywhere">{roomType.name}</span>
        <span className="shrink-0 text-2xs text-muted-foreground">{t('Free')}</span>
      </div>
      {view.columns.map((column) => (
        <DayCell key={column.day} column={column}>
          <span
            className={
              free.get(column.day) === 0
                ? 'flex h-full items-center justify-center text-xs font-semibold text-destructive-text tabular-nums'
                : 'flex h-full items-center justify-center text-xs text-muted-foreground tabular-nums'
            }
          >
            {free.get(column.day) ?? ''}
          </span>
        </DayCell>
      ))}
    </div>
  );
};
