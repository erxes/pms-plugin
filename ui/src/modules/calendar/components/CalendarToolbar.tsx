import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { addDays } from '@pms/api/dates';
import { Button, cn, PageSubHeader, Select } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { DayRange } from '~/components/DateRows.tsx';
import { useLabel } from '~/lib/format.ts';
import { SWATCHES } from '@/calendar/constants/tones.ts';
import { CALENDAR_PERIODS } from '@/calendar/constants/periods.ts';
import type { Filters } from '@/calendar/types/toolbar.ts';
import { ROOM_STATES } from '@/rooms/constants/roomOptions.ts';
import { roomStateFill } from '@/rooms/utils/roomStates.ts';
import { CalendarDates } from './CalendarDates.tsx';

/** What the bars' colours and the rooms' dots stand for. */
export const CalendarLegend = () => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();
  const item = 'flex items-center gap-1.5 text-xs text-muted-foreground';

  return (
    <div className="flex flex-col gap-1">
      <ul aria-label={t('Bookings')} className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {SWATCHES.map(([tone, className]) => (
          <li key={tone} className={item}>
            <span className={className} />
            {valueName(tone)}
          </li>
        ))}
      </ul>
      <ul aria-label={t('Rooms')} className="flex flex-wrap items-center gap-x-4 gap-y-1">
        {ROOM_STATES.map((state) => (
          <li key={state} className={item}>
            <span className={cn('size-2 shrink-0 rounded-full', roomStateFill(state))} />
            {valueName(state)}
          </li>
        ))}
      </ul>
    </div>
  );
};

const RoomTypeFilter = ({ types, type, onType }: Pick<Filters, 'types' | 'type' | 'onType'>) => {
  const { t } = useTranslation('pms');

  const selected = types.find(({ id }) => id === type);

  return (
    types.length > 1 && (
      <Select value={selected?.id ?? 'all'} onValueChange={(value) => onType(value ?? 'all')}>
        <Select.Trigger aria-label={t('Room type')} className="w-fit max-w-full">
          <Select.Value>{selected?.name ?? t('All room types')}</Select.Value>
        </Select.Trigger>
        <Select.Content>
          <Select.Item value="all">{t('All room types')}</Select.Item>
          {types.map(({ id, name }) => (
            <Select.Item key={id} value={id}>
              {name}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
    )
  );
};

const RangeFilter = ({ days, onDays }: Pick<Filters, 'days' | 'onDays'>) => {
  const { t } = useTranslation('pms');
  const period = (count: number) => t('calendar-days', '{{count}} days', { count });
  const periods = [...new Set([...CALENDAR_PERIODS, days])].toSorted((a, b) => a - b);

  return (
    <Select
      value={String(days)}
      onValueChange={(value) => {
        const next = Number(value);

        if (periods.includes(next)) onDays(next);
      }}
    >
      <Select.Trigger aria-label={t('Calendar range')} className="w-fit">
        <Select.Value>{period(days)}</Select.Value>
      </Select.Trigger>
      <Select.Content>
        {periods.map((count) => (
          <Select.Item key={count} value={String(count)}>
            {period(count)}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
};

export const CalendarToolbar = ({
  from,
  today,
  days,
  onMove,
  onDays,
  onRange,
  types,
  type,
  onType,
}: Filters & {
  from: string;
  today: string;
  onMove: (from: string) => void;
  onRange: (range: DayRange) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <PageSubHeader className="flex-wrap items-center">
      <div className="flex flex-wrap items-center gap-2">
        <div className="flex items-center rounded-md border">
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('Previous')}
            onClick={() => onMove(addDays(from, -days))}
          >
            <IconChevronLeft />
          </Button>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('Next')}
            onClick={() => onMove(addDays(from, days))}
          >
            <IconChevronRight />
          </Button>
        </div>
        <Button variant="outline" onClick={() => onMove(today)}>
          {t('Today')}
        </Button>
        <CalendarDates range={{ from, to: addDays(from, days - 1) }} onApply={onRange} />
        <RangeFilter days={days} onDays={onDays} />
        <RoomTypeFilter types={types} type={type} onType={onType} />
      </div>
    </PageSubHeader>
  );
};
