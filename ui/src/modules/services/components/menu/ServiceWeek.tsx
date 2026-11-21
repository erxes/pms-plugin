import { addDays, weekdayOf } from '@pms/api/dates';
import { IconChevronLeft, IconChevronRight } from '@tabler/icons-react';
import { Badge, Button, ToggleGroup, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useServiceWindowText } from '@/services/hooks/menu/useServiceWindowText.ts';
import { WEEKDAYS } from '@/services/constants/week.ts';
import { weekOf } from '@/services/utils/serviceWeek.ts';
import type { ServiceWeekProps } from '@/services/types/menu.ts';
import { ServiceWeekDay } from './ServiceWeekDay.tsx';

export const ServiceWeek = ({ service, day, today, onDay }: ServiceWeekProps) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const weekday = weekdayOf(day);
  const start = addDays(day, -((weekday + 6) % 7));
  const week = weekOf(service);
  const dates = (date: string, template: string) => format.date(`${date}T00:00:00`, template);

  const hoursOf = useServiceWindowText();

  return (
    <section className="flex flex-col gap-2">
      <header className="flex flex-wrap items-center justify-between gap-2">
        <h3 className="text-sm font-semibold">
          {dates(start, 'd MMM')} – {dates(addDays(start, 6), 'd MMM yyyy')}
        </h3>
        <div className="flex items-center gap-1">
          <Button
            size="icon"
            variant="ghost"
            aria-label={t('Previous week')}
            onClick={() => onDay(addDays(day, -7))}
          >
            <IconChevronLeft />
          </Button>
          <Button size="sm" variant="ghost" onClick={() => onDay(today)}>
            {t('Today')}
          </Button>
          <Button
            size="icon"
            variant="ghost"
            aria-label={t('Next week')}
            onClick={() => onDay(addDays(day, 7))}
          >
            <IconChevronRight />
          </Button>
        </div>
      </header>
      <ToggleGroup
        className="grid grid-cols-7 items-stretch"
        aria-label={t('Service hours')}
        value={[day]}
        onValueChange={([date]) => date && onDay(date)}
      >
        {WEEKDAYS.map((index, offset) => {
          const date = addDays(start, offset);
          const window = week[index];

          return (
            <ServiceWeekDay
              key={date}
              date={date}
              day={dates(date, 'd')}
              weekday={dates(date, 'EEE')}
              label={`${dates(date, 'EEEE d MMMM')}, ${hoursOf(window)}`}
              today={date === today}
              closed={!window}
            />
          );
        })}
      </ToggleGroup>
      <div className="flex flex-wrap items-center justify-between gap-2 border-y px-2 py-2.5">
        <span className="text-sm font-medium">{dates(day, 'EEEE, d MMMM')}</span>
        <Badge variant="secondary">{hoursOf(week[weekday])}</Badge>
      </div>
    </section>
  );
};
