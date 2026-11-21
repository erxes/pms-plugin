import { IconCalendar } from '@tabler/icons-react';
import { Button, DatePicker, Popover, ToggleGroup, useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { type DayRange, rangeOf, usePickerText } from '~/components/DateRows.tsx';
import { hotelDay } from '~/lib/format.ts';

const PRESETS = [7, 30, 90];

export const ReportPeriod = ({
  range,
  timezone,
  onApply,
}: {
  range: DayRange;
  timezone: string | undefined;
  onApply: (range: DayRange) => void;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const [open, setOpen] = useState(false);
  const [startDay, setStartDay] = useState<string>();
  const pickerText = usePickerText();
  const today = hotelDay(timezone);
  const presets = PRESETS.map((days) => ({ days, from: hotelDay(timezone, 1 - days) }));
  const active = presets.find(({ from }) => from === range.from && range.to === today);
  const start = format.date(`${range.from}T00:00:00`, 'MMM d');
  const end = format.date(`${range.to}T00:00:00`, 'MMM d');
  const label = t('Period');

  const changeOpen = (next: boolean) => {
    setOpen(next);

    if (!next) setStartDay(undefined);
  };

  const select = (next: DayRange) => {
    if (next.to) {
      onApply(next);
      changeOpen(false);
    } else {
      setStartDay(next.from || undefined);
    }
  };

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <Popover.Trigger render={<Button variant="outline" size="sm" />}>
        <IconCalendar aria-hidden />
        <span className="sr-only">{label} </span>
        {`${start} – ${end}`}
      </Popover.Trigger>
      <Popover.Content align="end" variant="compact">
        <div className="flex flex-col gap-2">
          <ToggleGroup
            aria-label={label}
            className="flex-wrap"
            variant="outline"
            size="sm"
            value={active ? [active.from] : []}
            onValueChange={([from]) => from && select({ from, to: today })}
          >
            {presets.map(({ days, from }) => (
              <ToggleGroup.Item key={days} value={from}>
                {t('last-days', { defaultValue: 'Last {{count}} days', count: days })}
              </ToggleGroup.Item>
            ))}
          </ToggleGroup>
          <DatePicker
            {...pickerText}
            inline
            mode="range"
            clearable={false}
            value={startDay ? { from: startDay, to: null } : range}
            onChange={(value) => select(rangeOf(value))}
          />
          {startDay && (
            <output className="px-3 pb-1 text-xs text-muted-foreground">
              {t('report-pick-last', 'Choose the last day.')}
            </output>
          )}
        </div>
      </Popover.Content>
    </Popover>
  );
};
