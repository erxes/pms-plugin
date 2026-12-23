import { ChartContainer, ChartTooltipContent, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import type { Outputs } from '~/lib/api.ts';
import { useMoneyText } from '~/lib/money.ts';

const tickText = { fill: 'var(--muted-foreground)', fontSize: 11 };

type Day = Outputs['report']['restaurant']['byDay'][number];

/** The period's restaurant sales, one bar a day, with the day's checks in the tooltip. */
export const RestaurantTrend = ({ days, currency }: { days: Day[]; currency: string }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const money = useMoneyText();
  const amount = (value: number) => money(value, currency);
  const dayName = (day: unknown) => (typeof day === 'string' ? format.date(`${day}T00:00:00`) : '');

  return (
    <div className="p-4">
      <ChartContainer
        config={{ sales: { label: t('Sales before tax'), color: 'var(--primary)' } }}
        className="aspect-auto h-56 min-w-0"
      >
        <BarChart title={t('Sales by day')} responsive data={days}>
          <CartesianGrid vertical={false} />
          <XAxis
            dataKey="day"
            tick={tickText}
            tickFormatter={dayName}
            tickLine={false}
            axisLine={false}
            interval="preserveStartEnd"
            minTickGap={24}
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
                labelFormatter={dayName}
                formatter={(value) => (typeof value === 'number' ? amount(value) : String(value))}
              />
            }
          />
          <Bar
            dataKey="sales"
            fill="var(--color-sales)"
            maxBarSize={32}
            radius={[3, 3, 0, 0]}
            isAnimationActive={false}
          />
        </BarChart>
      </ChartContainer>
    </div>
  );
};
