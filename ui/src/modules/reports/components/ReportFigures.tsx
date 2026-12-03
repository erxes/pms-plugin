import {
  IconCash,
  IconChartBar,
  IconChecks,
  IconClock,
  IconCoins,
  IconReceipt,
  IconRotate,
  IconSparkles,
  IconTool,
  IconTools,
} from '@tabler/icons-react';
import { useFormat } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Money, Percent } from '~/components/Cells.tsx';
import { Figure, Meter, Metric } from '~/components/Figures.tsx';
import type { Summary } from '@/reports/types/summary.ts';

const ROW = 'grid gap-3 @lg:grid-cols-2 @4xl:grid-cols-4';

/** How the rooms sold over the period, one card per headline figure. */
export const RoomFigures = ({ summary }: { summary: Pick<Summary, 'total' | 'currency'> }) => {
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
        </Figure>
      </Metric>
      <Metric icon={IconCash}>
        <Figure
          label={t('Room revenue')}
          value={<Money amount={total.roomRevenue} currency={currency} />}
        />
      </Metric>
      <Metric icon={IconCoins}>
        <Figure
          label={t('ADR')}
          value={<Money amount={total.adr} currency={currency} />}
          hint={t('report-adr-basis', {
            defaultValue: 'Room revenue ÷ {{sold}} room nights sold',
            sold: format.number(total.sold),
          })}
        />
      </Metric>
      <Metric icon={IconReceipt}>
        <Figure
          label={t('RevPAR')}
          value={<Money amount={total.revPar} currency={currency} />}
          hint={t('report-revpar-basis', {
            defaultValue: 'Room revenue ÷ {{available}} available room nights',
            available: format.number(total.available),
          })}
        />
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
            value={format.number(housekeeping.averageMinutes)}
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
