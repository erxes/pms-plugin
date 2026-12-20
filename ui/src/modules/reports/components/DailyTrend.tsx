import { Card, ChartContainer, ChartTooltipContent, ToggleGroup, useFormat } from 'erxes-ui';
import { useMoneyText } from '~/lib/money.ts';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, LabelList, Tooltip, XAxis, YAxis } from 'recharts';
import { NOT_AVAILABLE } from '~/components/Cells.tsx';
import type { Outputs } from '~/lib/api.ts';
import type { Summary } from '@/reports/types/summary.ts';

const tickText = { fill: 'var(--muted-foreground)', fontSize: 11 };

/** Bars carry their value when the chart has room for one per day. */
const LABELLED_DAYS = 31;

/**
 * The percent axis ends at the next ten above the busiest day, so a quiet month's bars are
 * not slivers under an empty 100%.
 */
const percentTicks = (values: number[]) => {
  const top = Math.min(100, Math.max(10, Math.ceil(Math.max(0, ...values) / 10) * 10));

  return [0, top / 2, top];
};

const METRICS = [
  { key: 'occupancy', label: 'Occupancy', title: 'Occupancy by day' },
  { key: 'roomRevenue', label: 'Room revenue', title: 'report-revenue-by-day' },
  { key: 'adr', label: 'ADR', title: 'ADR by day' },
  { key: 'pickedUp', label: 'Booked this week', title: 'Booking pickup by stay date' },
  { key: 'cancelled', label: 'Cancelled this week', title: 'Cancellations by stay date' },
  { key: 'sold', label: 'Booking pace', title: 'Rooms booked now and a year earlier' },
] as const;

type Props =
  | (Pick<Summary, 'days' | 'currency'> & { forecast?: false })
  | (Pick<Outputs['report']['forecast'], 'days' | 'currency'> & { forecast: true });

type Metric = (typeof METRICS)[number];

const TrendControls = ({
  forecast,
  selected,
  onSelect,
}: {
  forecast: boolean;
  selected: Metric;
  onSelect: (metric: Metric) => void;
}) => {
  const { t } = useTranslation('pms');
  const options = forecast ? METRICS : METRICS.slice(0, 3);

  return (
    <ToggleGroup
      aria-label={t('report-chart-metric', 'Chart metric')}
      className="flex-wrap"
      size="sm"
      variant="outline"
      value={[selected.key]}
      onValueChange={([key]) => {
        const next = options.find((option) => option.key === key);

        if (next) onSelect(next);
      }}
    >
      {options.map((option) => (
        <ToggleGroup.Item key={option.key} value={option.key}>
          {t(option.label)}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup>
  );
};

/** How the chart writes a day and a value of the metric. */
const useChartText = (metric: Metric['key'], currency: string) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const money = useMoneyText();

  const valueOf = (value: number) => {
    if (metric === 'occupancy') return `${format.number(value)}%`;

    if (metric === 'roomRevenue' || metric === 'adr') return money(value, currency);

    return format.number(value);
  };

  return {
    valueOf,
    dateOf: (day: string) => format.date(`${day}T00:00:00`, 'MMM d'),
    /** The pace chart names its two bars; the others show the value alone. */
    tipOf: (value: unknown, key: unknown) => {
      if (typeof value !== 'number') return NOT_AVAILABLE;

      if (metric !== 'sold') return valueOf(value);

      return `${key === 'lastYear' ? t('Same night last year') : t('Sold')}: ${valueOf(value)}`;
    },
  };
};

const Plot = ({
  days,
  currency,
  metric,
  title,
  label,
}: Pick<Props, 'days' | 'currency'> & { metric: Metric['key']; title: string; label: string }) => {
  const { t } = useTranslation('pms');
  const { dateOf, valueOf, tipOf } = useChartText(metric, currency);
  const percent = metric === 'occupancy';
  const ticks = percent ? percentTicks(days.map((day) => day.occupancy ?? 0)) : undefined;

  return (
    <ChartContainer
      config={{
        [metric]: { label, color: 'var(--primary)' },
        lastYear: { label: t('Same night last year'), color: 'var(--chart-2)' },
      }}
      className="mt-3 aspect-auto h-56 min-w-0"
    >
      <BarChart title={title} responsive data={days}>
        <CartesianGrid vertical={false} />
        <XAxis
          dataKey="day"
          tick={tickText}
          tickFormatter={dateOf}
          tickLine={false}
          axisLine={false}
          interval="preserveStartEnd"
          minTickGap={24}
        />
        <YAxis
          domain={ticks ? [0, ticks[2] ?? 100] : [0, 'auto']}
          ticks={ticks}
          tickCount={3}
          tick={tickText}
          tickFormatter={valueOf}
          tickLine={false}
          axisLine={false}
          width="auto"
        />
        <Tooltip
          content={
            <ChartTooltipContent
              labelFormatter={(day) => (typeof day === 'string' ? dateOf(day) : day)}
              formatter={tipOf}
            />
          }
        />
        <Bar
          dataKey={metric}
          fill={`var(--color-${metric})`}
          maxBarSize={32}
          radius={[3, 3, 0, 0]}
          isAnimationActive={false}
        >
          {percent && days.length <= LABELLED_DAYS && (
            <LabelList
              dataKey={metric}
              position="top"
              className="fill-muted-foreground"
              fontSize={10}
              formatter={(value) => (typeof value === 'number' && value > 0 ? valueOf(value) : '')}
            />
          )}
        </Bar>
        {metric === 'sold' && (
          <Bar
            dataKey="lastYear"
            fill="var(--color-lastYear)"
            maxBarSize={32}
            radius={[3, 3, 0, 0]}
            isAnimationActive={false}
          />
        )}
      </BarChart>
    </ChartContainer>
  );
};

export const DailyTrend = ({ days, currency, forecast }: Props) => {
  const { t } = useTranslation('pms');
  const [selected, setSelected] = useState<(typeof METRICS)[number]>(METRICS[0]);
  const metric = selected.key;

  const title = t(
    selected.title,
    selected.title === 'report-revenue-by-day' ? 'Room revenue by day' : selected.title,
  );

  const label = t(selected.label);

  return (
    <Card className="min-w-0">
      <section className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{title}</h2>
          <TrendControls forecast={forecast ?? false} selected={selected} onSelect={setSelected} />
        </div>

        <Plot days={days} currency={currency} metric={metric} title={title} label={label} />
      </section>
    </Card>
  );
};
