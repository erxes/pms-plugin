import { addDays } from '@pms/api/dates';
import { IconCalendar } from '@tabler/icons-react';
import { Button, DatePicker, Popover, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { MAX_CALENDAR_DAYS } from '@/calendar/constants/periods.ts';
import type { CalendarDatesProps } from '@/calendar/types/toolbar.ts';
import { rangeOf, usePickerText } from '~/components/DateRows.tsx';
import { usePeriodSelection } from '~/lib/usePeriodSelection.ts';

export const CalendarDates = ({ range, onApply }: CalendarDatesProps) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { open, startDay, changeOpen, select } = usePeriodSelection(onApply);
  const sameYear = range.from.slice(0, 4) === range.to.slice(0, 4);
  const start = format.date(`${range.from}T00:00:00`, sameYear ? 'MMM d' : 'MMM d, yyyy');
  const end = format.date(`${range.to}T00:00:00`, 'MMM d, yyyy');

  const bound = (offset: number) =>
    startDay ? new Date(`${addDays(startDay, offset)}T00:00:00`) : undefined;

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <Popover.Trigger
        render={<Button variant="outline" size="sm" className="w-fit shrink-0 whitespace-nowrap" />}
      >
        <IconCalendar aria-hidden />
        <span className="sr-only">{t('Dates')} </span>
        {`${start} – ${end}`}
      </Popover.Trigger>
      <Popover.Content align="start" variant="compact">
        <DatePicker
          {...usePickerText()}
          inline
          mode="range"
          clearable={false}
          value={startDay ? { from: startDay, to: null } : range}
          minDate={bound(1 - MAX_CALENDAR_DAYS)}
          maxDate={bound(MAX_CALENDAR_DAYS - 1)}
          onChange={(value) => select(rangeOf(value))}
        />
      </Popover.Content>
    </Popover>
  );
};
