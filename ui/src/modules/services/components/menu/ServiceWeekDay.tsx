import { cn, ToggleGroup } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { ServiceWeekDayProps } from '@/services/types/menu.ts';

export const ServiceWeekDay = ({
  day,
  date,
  weekday,
  label,
  today,
  closed,
}: ServiceWeekDayProps) => {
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
