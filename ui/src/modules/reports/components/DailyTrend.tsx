import {
  Card,
  ChartContainer,
  ChartTooltipContent,
  ToggleGroup,
  useFormat,
  useMoney,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import { NOT_AVAILABLE } from '~/components/Cells.tsx';
import type { Summary } from '@/reports/types/summary.ts';

const PERCENT_TICKS = [0, 50, 100];
const tickText = { fill: 'var(--muted-foreground)', fontSize: 11 };

type TrendMetric = 'occupancy' | 'roomRevenue';

const TrendControls = ({
  metric,
  onChange,
}: {
  metric: TrendMetric;
  onChange: (next: TrendMetric) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <ToggleGroup
      aria-label={t('report-chart-metric', 'Chart metric')}
      value={[metric]}
      onValueChange={([next]) => {
        if (next === 'occupancy' || next === 'roomRevenue') onChange(next);
      }}
      size="sm"
      variant="outline"
    >
      <ToggleGroup.Item value="occupancy">{t('Occupancy')}</ToggleGroup.Item>
      <ToggleGroup.Item value="roomRevenue">{t('Room revenue')}</ToggleGroup.Item>
    </ToggleGroup>
  );
};

export const DailyTrend = ({ days, currency }: Pick<Summary, 'days' | 'currency'>) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const money = useMoney();
  const [metric, setMetric] = useState<TrendMetric>('occupancy');
  const isRevenue = metric === 'roomRevenue';
  const label = isRevenue ? t('Room revenue') : t('Occupancy');

  const title = isRevenue
    ? t('report-revenue-by-day', 'Room revenue by day')
    : t('Occupancy by day');

  const dateOf = (day: string) => format.date(`${day}T00:00:00`, 'MMM d');

  const valueOf = (value: number) =>
    isRevenue ? money(value, currency) : `${format.number(value)}%`;

  return (
    <Card className="min-w-0">
      <section className="p-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold">{title}</h2>
          <TrendControls metric={metric} onChange={setMetric} />
        </div>

        <ChartContainer
          config={{ [metric]: { label, color: 'var(--primary)' } }}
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
              domain={isRevenue ? [0, 'auto'] : [0, 100]}
              ticks={isRevenue ? undefined : PERCENT_TICKS}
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
                  formatter={(value) =>
                    typeof value === 'number' ? valueOf(value) : NOT_AVAILABLE
                  }
                />
              }
            />
            <Bar
              dataKey={metric}
              fill={`var(--color-${metric})`}
              maxBarSize={32}
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
            />
          </BarChart>
        </ChartContainer>
      </section>
    </Card>
  );
};
