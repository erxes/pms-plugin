import { addDays } from '@pms/api/dates';
import { IconCalendar, IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { Button, DatePicker, Popover, toIsoDay, useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePickerText } from '~/components/DateRows.tsx';

const dateOf = (day: string) => new Date(`${day}T00:00:00`);

/** The day as a button that opens a calendar of the days up to today. */
const DayButton = ({
  day,
  today,
  onPick,
}: {
  day: string;
  today: string;
  onPick: (day: string) => void;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Trigger render={<Button variant="outline" size="sm" />}>
        <IconCalendar aria-hidden />
        <span className="sr-only">{t('Date')} </span>
        {format.date(`${day}T00:00:00`, 'EEE, MMM d')}
      </Popover.Trigger>
      <Popover.Content align="end" variant="compact">
        <DatePicker
          {...usePickerText()}
          inline
          clearable={false}
          value={day}
          maxDate={dateOf(today)}
          onChange={(picked) => {
            if (picked instanceof Date) {
              onPick(toIsoDay(picked));
              setOpen(false);
            }
          }}
        />
      </Popover.Content>
    </Popover>
  );
};

/** Back a day, today, forward a day up to today, and any past day picked. Sales have no future. */
export const DayBar = ({
  day,
  today,
  onChange,
}: {
  day: string;
  today: string;
  onChange: (day: string) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('Previous day')}
        onClick={() => onChange(addDays(day, -1))}
      >
        <IconChevronLeft />
      </Button>
      <Button variant="outline" size="sm" disabled={day >= today} onClick={() => onChange(today)}>
        {t('Today')}
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('Next day')}
        disabled={day >= today}
        onClick={() => onChange(addDays(day, 1))}
      >
        <IconChevronRight />
      </Button>
      <DayButton day={day} today={today} onPick={onChange} />
    </div>
  );
};
