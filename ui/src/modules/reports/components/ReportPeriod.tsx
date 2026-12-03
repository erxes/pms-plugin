import { IconCalendar } from '@tabler/icons-react';
import { Button, DatePicker, Popover, ToggleGroup, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { DayRange } from '~/components/DateRows.tsx';
import { rangeOf, usePickerText } from '~/components/DateRows.tsx';
import { daysThrough } from '@/reports/utils/reportRange.ts';
import type { usePeriodSelection } from '~/lib/usePeriodSelection.ts';
import { PRESETS } from '@/reports/constants/reportPeriods.ts';

/** The period button and its picker. The page owns `selection`, so an empty report can open it. */
export const ReportPeriod = ({
  range,
  today,
  selection,
}: {
  range: DayRange;
  today: string;
  selection: ReturnType<typeof usePeriodSelection>;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { open, startDay, changeOpen, select } = selection;
  const pickerText = usePickerText();

  const presets = [
    { id: 'today', label: t('Today'), from: today },
    { id: 'month', label: t('Month to date'), from: `${today.slice(0, 7)}-01` },
    ...PRESETS.map((days) => ({
      id: String(days),
      label: t('last-days', { defaultValue: 'Last {{count}} days', count: days }),
      from: daysThrough(today, days).from,
    })),
  ];

  const active = presets.find(({ from }) => from === range.from && range.to === today);
  const start = format.date(`${range.from}T00:00:00`, 'MMM d');
  const end = format.date(`${range.to}T00:00:00`, 'MMM d');
  const periodLabel = t('Period');

  return (
    <Popover open={open} onOpenChange={changeOpen}>
      <Popover.Trigger
        render={<Button variant="outline" size="sm" className="shrink-0 whitespace-nowrap" />}
      >
        <IconCalendar aria-hidden />
        <span className="sr-only">{periodLabel} </span>
        {`${start} – ${end}`}
      </Popover.Trigger>
      <Popover.Content align="end" variant="compact">
        <div className="flex flex-col gap-2">
          <ToggleGroup
            aria-label={periodLabel}
            className="flex-wrap"
            variant="outline"
            size="sm"
            value={active ? [active.id] : []}
            onValueChange={([id]) => {
              const chosen = presets.find((preset) => preset.id === id);

              if (chosen) select({ from: chosen.from, to: today });
            }}
          >
            {presets.map(({ id, label }) => (
              <ToggleGroup.Item key={id} value={id}>
                {label}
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
