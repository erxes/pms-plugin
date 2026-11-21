import type { Summary } from '@/reports/types/summary.ts';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { Figure, FigureStrip, Meter } from '~/components/Figures.tsx';
import { Section } from '~/components/Page.tsx';
import { Count, Percent } from './ReportTables.tsx';

const COLUMNS = 'grid-cols-1 @sm:grid-cols-2 @2xl:grid-cols-3';

/** How the rooms sold over the period. */
export const RoomFigures = ({ summary }: { summary: Summary }) => {
  const { t } = useTranslation('pms');
  const { total, currency } = summary;

  return (
    <Section title={t('Rooms')}>
      <FigureStrip className={COLUMNS}>
        <Figure label={t('Occupancy')} value={<Percent value={total.occupancy} />}>
          <Meter percent={total.occupancy} />
        </Figure>
        <Figure label={t('Room nights sold')} value={<Count value={total.sold} />} />
        <Figure label={t('Room nights available')} value={<Count value={total.rooms} />} />
        <Figure label={t('ADR')} value={<Money amount={total.adr} currency={currency} />} />
        <Figure label={t('RevPAR')} value={<Money amount={total.revPar} currency={currency} />} />
        <Figure
          label={t('Room revenue')}
          value={<Money amount={total.roomRevenue} currency={currency} />}
        />
      </FigureStrip>
    </Section>
  );
};

/** What housekeeping and maintenance did in the period. */
export const WorkFigures = ({ summary }: { summary: Summary }) => {
  const { t } = useTranslation('pms');
  const { housekeeping, maintenance, currency } = summary;

  return (
    <Section title={t('Operations')}>
      <FigureStrip className={COLUMNS}>
        <Figure label={t('Rooms cleaned')} value={<Count value={housekeeping.done} />} />
        <Figure
          label={t('Average cleaning minutes')}
          value={<Count value={housekeeping.averageMinutes} />}
        />
        <Figure label={t('Cleanings reopened')} value={<Count value={housekeeping.reopened} />} />
        <Figure label={t('Repairs opened')} value={<Count value={maintenance.opened} />} />
        <Figure label={t('Repairs completed')} value={<Count value={maintenance.completed} />} />
        <Figure
          label={t('Repair cost')}
          value={<Money amount={maintenance.cost} currency={currency} />}
        />
      </FigureStrip>
    </Section>
  );
};
