import {
  IconCash,
  IconChartBar,
  IconChecks,
  IconClock,
  IconCoins,
  IconMinus,
  IconReceipt,
  IconRotate,
  IconSparkles,
  IconTool,
  IconTools,
  IconTrendingDown,
  IconTrendingUp,
} from '@tabler/icons-react';
import { cn, useFormat } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Money, Percent } from '~/components/Cells.tsx';
import { Figure, Meter, Metric } from '~/components/Figures.tsx';
import type { Summary } from '@/reports/types/summary.ts';

const ROW = 'grid gap-3 @lg:grid-cols-2 @4xl:grid-cols-4';

type Total = Summary['total'];

const TRENDS = {
  up: { icon: IconTrendingUp, className: 'text-success-text' },
  down: { icon: IconTrendingDown, className: 'text-destructive-text' },
  flat: { icon: IconMinus, className: 'text-muted-foreground' },
};

const trendOf = (change: number): keyof typeof TRENDS => {
  if (change > 0) return 'up';

  if (change < 0) return 'down';

  return 'flat';
};

/**
 * How a figure moved since the period before: percentage points for a rate, per cent for an
 * amount. Nothing shows while either side is unknown, or for an amount that was zero before.
 */
const Change = ({
  now,
  before,
  unit,
}: {
  now: number | null;
  before: number | null | undefined;
  unit: 'points' | 'percent';
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  if (now === null || before === null || before === undefined) return null;

  if (unit === 'percent' && before === 0) return null;

  const change =
    Math.round((unit === 'points' ? now - before : ((now - before) / before) * 100) * 10) / 10;

  const trend = TRENDS[trendOf(change)];
  const Icon = trend.icon;
  const signed = `${change > 0 ? '+' : ''}${format.number(change)}`;

  return (
    <span className={cn('flex items-center gap-1 text-xs tabular-nums', trend.className)}>
      <Icon aria-hidden className="size-3.5 shrink-0" />
      {unit === 'points'
        ? t('report-change-points', {
            defaultValue: '{{change}} pts on the period before',
            change: signed,
          })
        : t('report-change-percent', {
            defaultValue: '{{change}}% on the period before',
            change: signed,
          })}
    </span>
  );
};

/**
 * How the rooms sold over the period, one card per headline figure, each with its change
 * from `previous`, the period of the same length just before, when it is given.
 */
export const RoomFigures = ({
  summary,
  previous,
}: {
  summary: Pick<Summary, 'total' | 'currency'>;
  previous?: Total;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { total, currency } = summary;

  return (
    <div className={ROW}>
      <Metric icon={IconChartBar}>
        <Figure
          label={t('Occupancy')}
          value={<Percent value={total.occupancy} />}
          hint={t('report-nights-sold', {
            defaultValue: '{{sold}} of {{available}} available room nights sold',
            sold: format.number(total.sold),
            available: format.number(total.available),
          })}
        >
          {total.outOfOrder > 0 && (
            <span className="text-xs text-muted-foreground">
              {total.available < total.rooms
                ? t('report-out-of-order-left-out', {
                    defaultValue: '{{count}} out-of-order nights left out of {{rooms}}',
                    count: total.outOfOrder,
                    rooms: format.number(total.rooms),
                  })
                : t('report-out-of-order-counted', {
                    defaultValue: '{{count}} out-of-order nights counted in',
                    count: total.outOfOrder,
                  })}
            </span>
          )}
          <Meter percent={total.occupancy ?? 0} />
          {previous && <Change now={total.occupancy} before={previous.occupancy} unit="points" />}
        </Figure>
      </Metric>
      <Metric icon={IconCash}>
        <Figure
          label={t('Room revenue')}
          value={<Money amount={total.roomRevenue} currency={currency} />}
          hint={t('report-room-revenue-basis', 'Nights sold in these dates, less discounts')}
        >
          {previous && (
            <Change now={total.roomRevenue} before={previous.roomRevenue} unit="percent" />
          )}
        </Figure>
      </Metric>
      <Metric icon={IconCoins}>
        <Figure
          label={t('ADR')}
          value={<Money amount={total.adr} currency={currency} />}
          hint={t('report-adr-basis', {
            defaultValue: 'Room revenue ÷ {{sold}} room nights sold',
            sold: format.number(total.sold - total.overstays),
          })}
        >
          {previous && <Change now={total.adr} before={previous.adr} unit="percent" />}
        </Figure>
      </Metric>
      <Metric icon={IconReceipt}>
        <Figure
          label={t('RevPAR')}
          value={<Money amount={total.revPar} currency={currency} />}
          hint={t('report-revpar-basis', {
            defaultValue: 'Room revenue ÷ {{available}} available room nights',
            available: format.number(total.available),
          })}
        >
          {previous && <Change now={total.revPar} before={previous.revPar} unit="percent" />}
        </Figure>
      </Metric>
    </div>
  );
};

const WorkSection = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="flex flex-col gap-2">
    <h2 className="text-sm font-semibold">{title}</h2>
    <div className="grid gap-3 @lg:grid-cols-3">{children}</div>
  </section>
);

/** What housekeeping and maintenance did in the period. */
export const WorkFigures = ({ summary }: { summary: Summary }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { housekeeping, maintenance, currency } = summary;

  return (
    <div className="flex flex-col gap-6">
      <WorkSection title={t('Housekeeping')}>
        <Metric icon={IconSparkles}>
          <Figure label={t('Rooms cleaned')} value={format.number(housekeeping.done)} />
        </Metric>
        <Metric icon={IconClock}>
          <Figure
            label={t('Average cleaning minutes')}
            value={
              housekeeping.averageMinutes === null
                ? '—'
                : format.number(housekeeping.averageMinutes)
            }
          />
        </Metric>
        <Metric icon={IconRotate}>
          <Figure
            label={t('Cleanings reopened')}
            value={format.number(housekeeping.reopened)}
            tone={housekeeping.reopened > 0 ? 'warning' : 'default'}
          />
        </Metric>
      </WorkSection>
      <WorkSection title={t('Maintenance')}>
        <Metric icon={IconTool}>
          <Figure label={t('Repairs opened')} value={format.number(maintenance.opened)} />
        </Metric>
        <Metric icon={IconChecks}>
          <Figure label={t('Repairs completed')} value={format.number(maintenance.completed)} />
        </Metric>
        <Metric icon={IconTools}>
          <Figure
            label={t('Repair cost')}
            value={<Money amount={maintenance.cost} currency={currency} />}
          />
        </Metric>
      </WorkSection>
    </div>
  );
};
