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
import { Money } from '~/components/Cells.tsx';
import { Figure, Meter, Metric } from '~/components/Figures.tsx';
import type { Summary } from '@/reports/types/summary.ts';

const ROW = 'grid gap-3 @lg:grid-cols-2 @4xl:grid-cols-4';

/** How the rooms sold over the period, one card per headline figure. */
export const RoomFigures = ({ summary }: { summary: Summary }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { total, currency } = summary;

  return (
    <div className={ROW}>
      <Metric icon={IconChartBar}>
        <Figure
          label={t('Occupancy')}
          value={`${format.number(total.occupancy)}%`}
          hint={t('report-nights-sold', {
            defaultValue: '{{sold}} of {{rooms}} room nights sold',
            sold: format.number(total.sold),
            rooms: format.number(total.rooms),
          })}
        >
          <Meter percent={total.occupancy} />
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
          hint={t('Average rate of a room sold')}
        />
      </Metric>
      <Metric icon={IconReceipt}>
        <Figure
          label={t('RevPAR')}
          value={<Money amount={total.revPar} currency={currency} />}
          hint={t('Room revenue per room')}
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
