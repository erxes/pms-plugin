import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { addDays } from '@pms/api/dates';
import { Button, DatePicker, PageSubHeader, Select, toIsoDay } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DayText } from '~/components/Cells.tsx';
import { usePickerText } from '~/components/DateRows.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useLabel } from '~/lib/format.ts';
import { SWATCHES } from './tones.ts';

const CALENDAR_PERIODS = [7, 14, 28];

export const CalendarLegend = () => {
  const valueName = useLabel();

  return (
    <ul className="flex flex-wrap items-center gap-x-4 gap-y-1">
      {SWATCHES.map(([tone, className]) => (
        <li key={tone} className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <span className={className} />
          {valueName(tone)}
        </li>
      ))}
    </ul>
  );
};

type Filters = {
  days: number;
  onDays: (days: number) => void;
  types: Outputs['calendar']['grid']['roomTypes'];
  type: string;
  onType: (type: string) => void;
};

const RoomTypeFilter = ({ types, type, onType }: Pick<Filters, 'types' | 'type' | 'onType'>) => {
  const { t } = useTranslation('pms');

  const all = t('All room types');

  return (
    types.length > 1 && (
      <Select value={type} onValueChange={(value) => onType(value ?? 'all')}>
        <Select.Trigger aria-label={t('Room type')}>
          <Select.Value>{types.find(({ id }) => id === type)?.name ?? all}</Select.Value>
        </Select.Trigger>
        <Select.Content>
          <Select.Item value="all">{all}</Select.Item>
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

  return (
    <Select
      value={String(days)}
      onValueChange={(value) => {
        const next = Number(value);

        if (CALENDAR_PERIODS.includes(next)) onDays(next);
      }}
    >
      <Select.Trigger aria-label={t('Calendar range')} className="w-auto">
        <Select.Value>{period(days)}</Select.Value>
      </Select.Trigger>
      <Select.Content>
        {CALENDAR_PERIODS.map((count) => (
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
  types,
  type,
  onType,
}: Filters & { from: string; today: string; onMove: (from: string) => void }) => {
  const { t } = useTranslation('pms');
  const pickerText = usePickerText();

  return (
    <PageSubHeader className="flex-wrap items-center justify-between">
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
        <div className="w-52 max-w-full">
          <DatePicker
            {...pickerText}
            className="w-full"
            variant="outline"
            aria-label={t('Start date')}
            clearable={false}
            value={from}
            onChange={(value) => {
              if (value instanceof Date) onMove(toIsoDay(value));
            }}
          />
        </div>
        <span className="text-sm text-muted-foreground" aria-live="polite">
          – <DayText value={addDays(from, days - 1)} />
        </span>
        <RangeFilter days={days} onDays={onDays} />
      </div>
      <RoomTypeFilter types={types} type={type} onType={onType} />
    </PageSubHeader>
  );
};
