import { ChartContainer, ChartTooltipContent, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import { Group } from '~/components/Figures.tsx';
import type { Outputs } from '~/lib/api.ts';

const ticks = [0, 50, 100];
const tickText = { fill: 'var(--muted-foreground)', fontSize: 11 };

export const OccupancyStrip = ({ days }: { days: Outputs['report']['summary']['days'] }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const title = t('Occupancy by day');
  const dateOf = (day: string) => format.date(`${day}T00:00:00`, 'MMM d');
  const percentOf = (value: number) => `${format.number(value)}%`;

  if (!days.length) return null;

  return (
    <Group title={title}>
      <ChartContainer
        config={{ occupancy: { label: `${t('Occupancy')} (%)`, color: 'var(--primary)' } }}
        className="mx-3 mt-2 mb-1 aspect-auto h-24 min-w-0"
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
            domain={[0, 100]}
            ticks={ticks}
            tick={tickText}
            tickFormatter={percentOf}
            tickLine={false}
            axisLine={false}
            width={44}
          />
          <Tooltip
            content={
              <ChartTooltipContent
                labelFormatter={(day) => (typeof day === 'string' ? dateOf(day) : day)}
              />
            }
          />
          <Bar
            dataKey="occupancy"
            fill="var(--color-occupancy)"
            maxBarSize={32}
            radius={[3, 3, 0, 0]}
            isAnimationActive={false}
          />
        </BarChart>
      </ChartContainer>
    </Group>
  );
};
