import { IconChevronLeft, IconChevronRight, IconClockEdit } from '@tabler/icons-react';
import { addDays, weekdayOf } from '@pms/api/dates';
import { Badge, Button, cn, ToggleGroup, type TRecordSlotProps, useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Loaded } from '~/components/Panel.tsx';
import { TabBody } from '~/components/TabBody.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useHotelToday } from '~/lib/property.tsx';
import { ServiceDay } from './ServiceDay.tsx';
import { endsNextDay, useServiceHoursText } from '@/services/ServiceHours.tsx';
import { ServiceWeekEditor, WEEKDAYS, weekOf } from './ServiceWeekEditor.tsx';
import { type MenuLine, useService } from './service.ts';

const WeekDay = ({
  day,
  date,
  weekday,
  label,
  today,
  closed,
}: {
  day: string;
  date: string;
  weekday: string;
  label: string;
  today: boolean;
  closed: boolean;
}) => {
  const { t } = useTranslation('pms');

  return (
    <ToggleGroup.Item
      value={date}
      aria-current={today ? 'date' : undefined}
      aria-label={label}
      size="icon-sm"
      className="h-auto min-h-16 w-full min-w-0 flex-col text-center"
    >
      <span className="text-xs text-muted-foreground">{weekday}</span>
      <strong
        className={cn(
          'grid size-6 place-items-center rounded-full text-sm tabular-nums',
          today && 'bg-primary text-primary-foreground',
        )}
      >
        {day}
      </strong>
      {closed && (
        <span className="text-2xs text-muted-foreground">{t('service-day-closed', 'Closed')}</span>
      )}
    </ToggleGroup.Item>
  );
};

const useHoursOf = () => {
  const { t } = useTranslation('pms');

  return (window: ReturnType<typeof weekOf>[number] | undefined) => {
    if (!window) return t('service-day-closed', 'Closed');

    if (!window.opensAt && !window.closesAt) return t('service-all-day', 'Open all day');

    const close = window.closesAt ?? '24:00';

    const end = endsNextDay(window)
      ? t('service-next-day', '{{time}} next day', { time: close })
      : close;

    return `${window.opensAt ?? '00:00'} – ${end}`;
  };
};

const Week = ({
  service,
  day,
  today,
  onDay,
}: {
  service: MenuLine;
  day: string;
  today: string;
  onDay: (day: string) => void;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const weekday = weekdayOf(day);
  const start = addDays(day, -((weekday + 6) % 7));
  const week = weekOf(service);
  const dates = (date: string, template: string) => format.date(`${date}T00:00:00`, template);

  const hoursOf = useHoursOf();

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
            <WeekDay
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

const Hours = ({ service }: { service: MenuLine }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const summary = useServiceHoursText()(service);
  const [editing, setEditing] = useState(false);
  const today = useHotelToday(service.propertyId);
  const [picked, setPicked] = useState('');
  const day = picked || today;

  if (editing && can('pms.service.manage')) {
    return <ServiceWeekEditor service={service} date={day} done={() => setEditing(false)} />;
  }

  return (
    <TabBody>
      <header className="mb-2 flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">{t('Service hours')}</h2>
          <p className="mt-0.5 text-sm text-muted-foreground">{summary || service.timezone}</p>
        </div>
        {can('pms.service.manage') && (
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}>
            <IconClockEdit />
            {t('Edit service hours')}
          </Button>
        )}
      </header>
      <Week service={service} day={day} today={today} onDay={setPicked} />
      <ServiceDay service={service} day={day} />
    </TabBody>
  );
};

export const ServiceHoursTab = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useService(contentId)}>
    {(service) => <Hours key={service.id} service={service} />}
  </Loaded>
);
