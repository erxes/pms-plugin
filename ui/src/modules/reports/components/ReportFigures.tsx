import type { Summary } from '@/reports/types/summary.ts';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { Figure, FigureGrid, FigureStrip, Group } from '~/components/Figures.tsx';
import { Count, Percent } from './ReportTables.tsx';

/** How the rooms sold over the period. */
export const RoomFigures = ({ summary }: { summary: Summary }) => {
  const { t } = useTranslation('pms');
  const { total, currency } = summary;

  return (
    <FigureStrip className="shrink-0 grid-cols-2 @lg:grid-cols-3 @5xl:grid-cols-6 *:p-3">
      <Figure label={t('Occupancy')} value={<Percent value={total.occupancy} />} />
      <Figure label={t('Room nights sold')} value={<Count value={total.sold} />} />
      <Figure label={t('Room nights available')} value={<Count value={total.rooms} />} />
      <Figure
        label={t('Room revenue')}
        value={<Money amount={total.roomRevenue} currency={currency} />}
      />
      <Figure label={t('ADR')} value={<Money amount={total.adr} currency={currency} />} />
      <Figure label={t('RevPAR')} value={<Money amount={total.revPar} currency={currency} />} />
    </FigureStrip>
  );
};

/** What housekeeping and maintenance did in the period. */
export const WorkFigures = ({ summary }: { summary: Summary }) => {
  const { t } = useTranslation('pms');
  const { housekeeping, maintenance, currency } = summary;

  return (
    <div className="grid gap-3 @4xl:grid-cols-2">
      <Group title={t('Housekeeping')}>
        <FigureGrid className="grid-cols-2 gap-x-3 p-3 @lg:grid-cols-3">
          <Figure label={t('Rooms cleaned')} value={<Count value={housekeeping.done} />} />
          <Figure
            label={t('Average cleaning minutes')}
            value={<Count value={housekeeping.averageMinutes} />}
          />
          <Figure label={t('Cleanings reopened')} value={<Count value={housekeeping.reopened} />} />
        </FigureGrid>
      </Group>
      <Group title={t('Maintenance')}>
        <FigureGrid className="grid-cols-2 gap-x-3 p-3 @lg:grid-cols-3">
          <Figure label={t('Repairs opened')} value={<Count value={maintenance.opened} />} />
          <Figure label={t('Repairs completed')} value={<Count value={maintenance.completed} />} />
          <Figure
            label={t('Repair cost')}
            value={<Money amount={maintenance.cost} currency={currency} />}
          />
        </FigureGrid>
      </Group>
    </div>
  );
};
