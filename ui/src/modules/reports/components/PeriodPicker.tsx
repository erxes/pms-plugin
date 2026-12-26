import { IconCalendar } from '@tabler/icons-react';
import { Button, DatePicker, Popover, ToggleGroup } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { DayRange } from '~/components/DateRows.tsx';
import { dateOf, rangeOf, usePickerText } from '~/components/DateRows.tsx';
import type { usePeriodSelection } from '~/lib/usePeriodSelection.ts';

interface Preset {
  id: string;
  label: string;
  range: DayRange;
}

/** A period button and its picker: the usual periods to press, or two days on the calendar. */
export const PeriodPicker = ({
  name,
  label,
  range,
  presets,
  selection,
  min,
}: {
  name: string;
  label: string;
  range: DayRange;
  presets: Preset[];
  selection: ReturnType<typeof usePeriodSelection>;
  min?: string;
}) => {
  const { t } = useTranslation('pms');
  const { open, startDay, changeOpen, select } = selection;
  const pickerText = usePickerText();

  const active = presets.find(
    (preset) => preset.range.from === range.from && preset.range.to === range.to,
  );

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <Popover.Trigger
        render={<Button variant="outline" size="sm" className="shrink-0 whitespace-nowrap" />}
      >
        <IconCalendar aria-hidden />
        <span className="sr-only">{name} </span>
        {label}
      </Popover.Trigger>
      <Popover.Content align="end" variant="compact">
        <div className="flex flex-col gap-2">
          <ToggleGroup
            aria-label={name}
            className="flex-wrap"
            variant="outline"
            size="sm"
            value={active ? [active.id] : []}
            onValueChange={([id]) => {
              const chosen = presets.find((preset) => preset.id === id);

              if (chosen) select(chosen.range);
            }}
          >
            {presets.map((preset) => (
              <ToggleGroup.Item key={preset.id} value={preset.id}>
                {preset.label}
              </ToggleGroup.Item>
            ))}
          </ToggleGroup>
          <DatePicker
            {...pickerText}
            inline
            mode="range"
            clearable={false}
            minDate={dateOf(min)}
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
