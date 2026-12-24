import { addDays } from '@pms/api/dates';
import { IconCalendar, IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { Button, cn, DatePicker, Popover, toIsoDay, useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { usePickerText } from '~/components/DateRows.tsx';

type DayBarProps = {
  day: string;
  today: string;
  setDay: (day: string) => void;
  /** The last day to pick, if any: sales have no future, bookings do. */
  last?: string | undefined;
  /** What the button that goes back to `today` says, when not Today. */
  todayLabel?: string | undefined;
};

/** The day as a button that opens a calendar to pick another. */
const DayButton = ({ day, setDay, last }: DayBarProps) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Popover.Trigger render={<Button variant="outline" size="sm" />}>
        <IconCalendar aria-hidden />
        <span className="sr-only">{t('Date')} </span>
        {format.date(`${day}T00:00:00`)}
      </Popover.Trigger>
      <Popover.Content align="end" variant="compact">
        <DatePicker
          {...usePickerText()}
          inline
          clearable={false}
          value={day}
          {...(last && { maxDate: new Date(`${last}T00:00:00`) })}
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
  const { day, today, setDay, last, todayLabel } = props;
  const { t } = useTranslation('pms');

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
      <Button
        variant="outline"
        size="sm"
        // Nothing to press on the day itself: a phone keeps the room for the day's date.
        className={cn(day === today && 'hidden sm:inline-flex')}
        disabled={day === today}
        onClick={() => setDay(today)}
      >
        {todayLabel ?? t('Today')}
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('Next day')}
        disabled={last !== undefined && day >= last}
        onClick={() => setDay(addDays(day, 1))}
      >
        <IconChevronRight />
      </Button>
      <DayButton {...props} />
    </div>
  );
};
