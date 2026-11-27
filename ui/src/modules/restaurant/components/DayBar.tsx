import { addDays } from '@pms/api/dates';
import { IconCalendar, IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { Button, DatePicker, Popover, toIsoDay, useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePickerText } from '~/components/DateRows.tsx';

type DayBarProps = {
  day: string;
  today: string;
  setDay: (day: string) => void;
  /** Stop at today: sales have no future, bookings do. */
  upToToday?: boolean;
};

/** The day as a button that opens a calendar to pick another. */
const DayButton = ({ day, today, setDay, upToToday }: DayBarProps) => {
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
          {...(upToToday && { maxDate: new Date(`${today}T00:00:00`) })}
          onChange={(picked) => {
            if (picked instanceof Date) {
              setDay(toIsoDay(picked));
              setOpen(false);
            }
          }}
        />
      </Popover.Content>
    </Popover>
  );
};

/** Back a day, today, forward a day, and any day picked. */
export const DayBar = (props: DayBarProps) => {
  const { day, today, setDay, upToToday } = props;
  const { t } = useTranslation('pms');
  const last = upToToday && day >= today;

  return (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('Previous day')}
        onClick={() => setDay(addDays(day, -1))}
      >
        <IconChevronLeft />
      </Button>
      <Button variant="outline" size="sm" disabled={day === today} onClick={() => setDay(today)}>
        {t('Today')}
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('Next day')}
        disabled={last}
        onClick={() => setDay(addDays(day, 1))}
      >
        <IconChevronRight />
      </Button>
      <DayButton {...props} />
    </div>
  );
};
