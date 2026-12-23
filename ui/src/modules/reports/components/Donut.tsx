import type { Icon } from '@tabler/icons-react';
import { ChartContainer, ChartTooltipContent, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Pie, PieChart, Tooltip } from 'recharts';
import { Blank } from '~/components/Blank.tsx';
import { Section } from '~/components/Section.tsx';

export interface Slice {
  key: string;
  label: string;
  value: number;
  color?: string;
  /** A second line under the label, such as the reservations and nights of a channel. */
  detail?: string;
}

type Colored = Slice & { color: string };

type Format = (value: number) => string;

/**
 * Five theme colours far apart in hue go to the largest slices, so neighbours never look alike;
 * the rest share a muted one.
 */
const COLORS = [
  'var(--primary)',
  'var(--info)',
  'var(--success)',
  'var(--warning)',
  'var(--chart-1)',
];

const colorAt = (index: number) => COLORS[index] ?? 'var(--muted-foreground)';

const Swatch = ({ color }: { color: string }) => {
  const cssVariables: Record<`--${string}`, string> = { '--swatch': color };

  return <span className="size-2.5 shrink-0 rounded-full bg-(--swatch)" style={cssVariables} />;
};

/** The ring of the slices above zero. */
const Ring = ({
  title,
  slices,
  formatValue,
}: {
  title: string;
  slices: Colored[];
  formatValue: Format;
}) => {
  const ring = slices.filter((slice) => slice.value > 0);

  const config = Object.fromEntries(
    slices.map((slice) => [slice.key, { label: slice.label, color: slice.color }]),
  );

  return (
    <div className="size-40 shrink-0">
      <ChartContainer config={config} className="aspect-square size-40">
        <PieChart title={title} responsive>
          <Tooltip
            content={
              <ChartTooltipContent
                hideLabel
                nameKey="key"
                formatter={(value) =>
                  typeof value === 'number' ? formatValue(value) : String(value)
                }
              />
            }
          />
          <Pie
            data={ring.map((slice) => ({ ...slice, fill: `var(--color-${slice.key})` }))}
            dataKey="value"
            nameKey="key"
            innerRadius="62%"
            outerRadius="100%"
            // A lone slice is a whole ring; a stroke would cut it at the top.
            stroke={ring.length > 1 ? 'var(--background)' : 'none'}
            isAnimationActive={false}
          />
        </PieChart>
      </ChartContainer>
    </div>
  );
};

/** Each slice's colour, name, value and share of the ring. */
const Legend = ({ slices, formatValue }: { slices: Colored[]; formatValue: Format }) => {
  const format = useFormat();
  const whole = slices.reduce((sum, slice) => sum + Math.max(slice.value, 0), 0);

  return (
    <ul className="flex w-full min-w-0 flex-col gap-2.5">
      {slices.map((slice) => (
        <li key={slice.key} className="flex min-w-0 items-start gap-2 text-sm">
          <span className="flex h-5 items-center">
            <Swatch color={slice.value > 0 ? slice.color : 'var(--muted)'} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="wrap-break-word">{slice.label}</span>
            {slice.detail && <span className="text-xs text-muted-foreground">{slice.detail}</span>}
          </span>
          <span className="flex flex-col items-end tabular-nums">
            <span className="font-medium">{formatValue(slice.value)}</span>
            {slice.value > 0 && (
              <span className="text-xs text-muted-foreground">
                {`${format.number(Math.round((slice.value / whole) * 1000) / 10)}%`}
              </span>
            )}
          </span>
        </li>
      ))}
    </ul>
  );
};

/** What the whole was reduced by, such as discounts: a line each, under the legend. */
const Deductions = ({ slices, formatValue }: { slices: Slice[]; formatValue: Format }) => (
  <ul className="flex w-full min-w-0 flex-col gap-2.5 border-t pt-2.5">
    {slices.map((slice) => (
      <li key={slice.key} className="flex min-w-0 items-start gap-2 text-sm">
        <span className="min-w-0 flex-1 wrap-break-word text-muted-foreground">{slice.label}</span>
        <span className="font-medium tabular-nums">{formatValue(slice.value)}</span>
      </li>
    ))}
  </ul>
);

/**
 * A share of a whole as a ring, with the total in the header and a legend that gives each
 * slice's value and share. A slice at zero stays in the legend but not in the ring, so a
 * complimentary stay still shows its channel; one below zero, such as a discount, is a line of
 * its own under the legend. `totalLabel` names what the total counts.
 */
export const Donut = ({
  title,
  slices,
  total,
  formatValue,
  empty,
  totalLabel,
}: {
  title: string;
  slices: Slice[];
  total: number;
  formatValue: Format;
  /** What shows when there are no slices. */
  empty: { icon: Icon; title: string; hint: string };
  totalLabel?: string;
}) => {
  const { t } = useTranslation('pms');

  const colored = slices
    .filter((slice) => slice.value >= 0)
    .toSorted((a, b) => b.value - a.value)
    .map((slice, index) => ({ ...slice, color: slice.color ?? colorAt(index) }));

  const deductions = slices.filter((slice) => slice.value < 0);

  return (
    <Section
      title={title}
      actions={
        slices.length > 0 && (
          <span className="text-sm whitespace-nowrap">
            <span className="text-muted-foreground">{`${totalLabel ?? t('Total')}: `}</span>
            <span className="font-semibold tabular-nums">{formatValue(total)}</span>
          </span>
        )
      }
    >
      {slices.length ? (
        <div className="@container">
          <div className="flex flex-col items-center gap-4 p-4 @md:flex-row @md:items-start">
            {colored.some((slice) => slice.value > 0) && (
              <Ring title={title} slices={colored} formatValue={formatValue} />
            )}
            <div className="flex w-full min-w-0 flex-col gap-2.5">
              <Legend slices={colored} formatValue={formatValue} />
              {deductions.length > 0 && (
                <Deductions slices={deductions} formatValue={formatValue} />
              )}
            </div>
          </div>
        </div>
      ) : (
        <Blank icon={empty.icon} title={empty.title} hint={empty.hint} />
      )}
    </Section>
  );
};
