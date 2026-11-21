import type { DayColumn, DayKind } from '@/calendar/types/grid.ts';
import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { monthsOf } from '@/calendar/utils/lanes.ts';

const HEAD_KINDS: Record<DayKind, string> = {
  plain: 'pms-bar flex flex-col items-center gap-0.5 border-l py-1.5',
  weekend: 'pms-bar flex flex-col items-center gap-0.5 border-l bg-muted py-1.5',
  today: 'pms-bar flex flex-col items-center gap-0.5 border-l bg-primary/10 py-1.5',
};

const Month = ({ day, start, span }: { day: string; start: number; span: number }) => {
  const format = useFormat();

  const cssVariables: Record<`--${string}`, string> = {
    '--start': String(start + 2),
    '--span': String(span),
    '--lane': '1',
  };

  return (
    <div className="pms-bar truncate px-2 pt-2 text-xs font-semibold" style={cssVariables}>
      {format.date(`${day}T00:00:00`, span > 2 ? 'LLLL yyyy' : 'LLL')}
    </div>
  );
};

const HeadDay = ({ column }: { column: DayColumn }) => {
  const format = useFormat();
  const date = `${column.day}T00:00:00`;
  const today = column.kind === 'today';

  const cssVariables: Record<`--${string}`, string> = {
    '--start': String(column.index + 2),
    '--span': '1',
    '--lane': '2',
  };

  return (
    <div className={HEAD_KINDS[column.kind]} style={cssVariables}>
      <span
        className={
          today ? 'text-2xs font-semibold uppercase' : 'text-2xs text-muted-foreground uppercase'
        }
      >
        {format.date(date, 'EEE')}
      </span>
      <span
        className={
          today
            ? 'flex size-6 items-center justify-center rounded-full bg-primary text-sm font-semibold text-primary-foreground tabular-nums'
            : 'flex size-6 items-center justify-center text-sm font-medium tabular-nums'
        }
      >
        {format.date(date, 'd')}
      </span>
    </div>
  );
};

/** The chart's head, which stays put: the months, then each night's weekday and day. */
export const CalendarHeader = ({ columns }: { columns: DayColumn[] }) => {
  const { t } = useTranslation('pms');
  const cssVariables: Record<`--${string}`, string> = { '--lanes': '2' };

  return (
    <div className="pms-calendar sticky top-0 z-30 border-b bg-sidebar" style={cssVariables}>
      <div className="pms-label sticky left-0 z-10 flex items-end border-r bg-sidebar px-3 py-2 text-xs font-semibold text-muted-foreground">
        {t('Room')}
      </div>
      {monthsOf(columns.map((column) => column.day)).map((month) => (
        <Month key={month.day} day={month.day} start={month.start} span={month.span} />
      ))}
      {columns.map((column) => (
        <HeadDay key={column.day} column={column} />
      ))}
    </div>
  );
};
