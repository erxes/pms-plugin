import { ChartContainer, ChartLegendContent, ChartTooltipContent, cn } from 'erxes-ui';
import { useMoneyText } from '~/lib/money.ts';
import { useTranslation } from 'react-i18next';
import { Section } from '~/components/Section.tsx';
import { Bar, BarChart, CartesianGrid, Legend, Tooltip, XAxis, YAxis } from 'recharts';
import type { DaySummary } from '@/restaurant/types.ts';

const tickText = { fill: 'var(--muted-foreground)', fontSize: 11 };

type Hours = DaySummary['byHour'];

/** The hours the outlets sell in: from the first with a sale to the last, at least 8 to 22. */
const openHours = (hours: Hours, before: Hours) => {
  const sold = [...hours, ...before].filter((hour) => hour.sales > 0).map((hour) => hour.hour);
  const from = Math.min(8, ...sold);
  const to = Math.max(22, ...sold);

  return hours
    .filter((hour) => hour.hour >= from && hour.hour <= to)
    .map((hour) => ({
      ...hour,
      before: before.find((one) => one.hour === hour.hour)?.sales ?? 0,
    }));
};

const hourName = (hour: number) => `${String(hour).padStart(2, '0')}:00`;

/** The hour that sold most, or none on a quiet day. */
const busiest = (hours: Hours) =>
  hours.reduce<Hours[number] | undefined>(
    (best, hour) => (hour.sales > (best?.sales ?? 0) ? hour : best),
    undefined,
  );

/** One series' line in the tooltip: its swatch, which day, and the amount. */
const TipRow = ({ before, value }: { before: boolean; value: string }) => {
  const { t } = useTranslation('pms');

  return (
    <span className="flex w-full items-center justify-between gap-4">
      <span className="flex items-center gap-1.5 text-muted-foreground">
        <span
          className={cn(
            'size-2 rounded-xs',
            before ? 'bg-(--color-before)/30' : 'bg-(--color-sales)',
          )}
        />
        {before ? t('Day before') : t('This day')}
      </span>
      <span className="font-medium tabular-nums">{value}</span>
    </span>
  );
};

const tipRow = (amount: (value: number) => string) => (value: unknown, name: unknown) => (
  <TipRow
    before={name === 'before'}
    value={typeof value === 'number' ? amount(value) : String(value)}
  />
);

const HourBars = ({
  title,
  summary,
  before,
  amount,
}: {
  title: string;
  summary: DaySummary;
  before?: DaySummary;
  amount: (value: number) => string;
}) => (
  <BarChart
    title={title}
    responsive
    data={openHours(summary.byHour, before?.byHour ?? [])}
    barGap={2}
  >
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
          formatter={tipRow(amount)}
        />
      }
    />
    {before && <Legend content={<ChartLegendContent />} />}
    {before && (
      <Bar
        dataKey="before"
        fill="var(--color-before)"
        fillOpacity={0.3}
        maxBarSize={14}
        radius={[3, 3, 0, 0]}
        isAnimationActive={false}
      />
    )}
    <Bar
      dataKey="sales"
      fill="var(--color-sales)"
      maxBarSize={14}
      radius={[3, 3, 0, 0]}
      isAnimationActive={false}
    />
  </BarChart>
);

/** The day's sales by the hour checks closed, beside the same hour the day before. */
export const SalesByHour = ({ summary, before }: { summary: DaySummary; before?: DaySummary }) => {
  const { t } = useTranslation('pms');
  const money = useMoneyText();
  const title = t('Sales by hour');
  const amount = (value: number) => money(value, summary.currency);
  const peak = busiest(summary.byHour);
  // A day before with no sales adds an empty series and a legend for nothing.
  const compare = before?.byHour.some((hour) => hour.sales > 0) ? before : undefined;

  return (
    <Section
      title={title}
      actions={
        peak && (
          <span className="text-sm whitespace-nowrap">
            <span className="text-muted-foreground">{`${t('Busiest hour')}: `}</span>
            <span className="font-semibold tabular-nums">{hourName(peak.hour)}</span>
          </span>
        )
      }
    >
      <div className="p-4">
        <ChartContainer
          config={{
            sales: { label: t('This day'), color: 'var(--primary)' },
            before: { label: t('Day before'), color: 'var(--muted-foreground)' },
          }}
          className="aspect-auto h-56 min-w-0"
        >
          <HourBars title={title} summary={summary} before={compare} amount={amount} />
        </ChartContainer>
      </div>
    </Section>
  );
};
