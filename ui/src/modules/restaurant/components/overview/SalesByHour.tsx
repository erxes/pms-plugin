import { ChartContainer, ChartTooltipContent, useMoney } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Group } from '~/components/Figures.tsx';
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import type { DaySummary } from '@/restaurant/types.ts';

const tickText = { fill: 'var(--muted-foreground)', fontSize: 11 };

/** The hours the outlets sell in: from the first with a sale to the last, at least 8 to 22. */
const openHours = (hours: DaySummary['byHour']) => {
  const sold = hours.filter((hour) => hour.sales > 0).map((hour) => hour.hour);
  const from = Math.min(8, ...sold);
  const to = Math.max(22, ...sold);

  return hours.filter((hour) => hour.hour >= from && hour.hour <= to);
};

const hourName = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

export const SalesByHour = ({ summary }: { summary: DaySummary }) => {
  const { t } = useTranslation('pms');
  const money = useMoney();
  const title = t('Sales by hour');
  const amount = (value: number) => money(value, summary.currency);

  return (
    <Group title={title}>
      <div className="p-4">
        <ChartContainer
          config={{ sales: { label: t('Sales'), color: 'var(--primary)' } }}
          className="aspect-auto h-40 min-w-0"
        >
          <BarChart title={title} responsive data={openHours(summary.byHour)}>
            <CartesianGrid vertical={false} />
            <XAxis
              dataKey="hour"
              tick={tickText}
              tickFormatter={hourName}
              tickLine={false}
              axisLine={false}
              interval="preserveStartEnd"
              minTickGap={16}
            />
            <YAxis
              tickCount={3}
              tick={tickText}
              tickFormatter={amount}
              tickLine={false}
              axisLine={false}
              width="auto"
            />
            <Tooltip
              content={
                <ChartTooltipContent
                  labelFormatter={(hour) => (typeof hour === 'number' ? hourName(hour) : hour)}
                  formatter={(value) => (typeof value === 'number' ? amount(value) : String(value))}
                />
              }
            />
            <Bar
              dataKey="sales"
              fill="var(--color-sales)"
              maxBarSize={28}
              radius={[3, 3, 0, 0]}
              isAnimationActive={false}
            />
          </BarChart>
        </ChartContainer>
      </div>
    </Group>
  );
};
