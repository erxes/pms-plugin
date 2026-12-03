import { useAccess } from '~/lib/access.tsx';
import { IconBed, IconCash, IconChartBar, IconCoins, IconReceipt } from '@tabler/icons-react';
import { cn, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money, Percent } from '~/components/Cells.tsx';
import { Figure, FigureGrid, Group, Meter, Metric } from '~/components/Figures.tsx';
import { OutstandingStats } from '~/modules/overview/components/OutstandingStats.tsx';
import type { Outputs } from '~/lib/api.ts';
import { propertySearch } from '~/lib/property.tsx';

type Overview = Outputs['report']['overview'];

interface Props {
  overview: Overview;
  propertyId: string;
}

/** Tonight's headline: how full the hotel is and, for who may see money, at what rate. */
export const Headline = ({ overview }: { overview: Overview }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { day, rates, currency } = overview;

  return (
    <div className={cn('grid gap-4 @lg:grid-cols-2', rates && '@4xl:grid-cols-3 @7xl:grid-cols-5')}>
      <Metric icon={IconChartBar}>
        <Figure label={t('Occupancy')} value={<Percent value={day.occupancy} />}>
          <Meter percent={day.occupancy ?? 0} />
        </Figure>
      </Metric>
      <Metric icon={IconBed}>
        <Figure
          label={t('Rooms sold')}
          value={`${format.number(day.sold)} / ${format.number(day.available)}`}
          hint={t('rooms-of-total', {
            defaultValue: '{{rooms}} rooms, {{count}} out of order',
            rooms: format.number(day.rooms),
            count: day.outOfOrder,
          })}
        />
      </Metric>
      {rates && (
        <>
          <Metric icon={IconCash}>
            <Figure
              label={t('Room revenue')}
              value={<Money amount={rates.roomRevenue} currency={currency} />}
              hint={t('Tonight, rooms sold at their price')}
            />
          </Metric>
          <Metric icon={IconCoins}>
            <Figure
              label={t('ADR')}
              value={<Money amount={rates.adr} currency={currency} />}
              hint={t('Average rate of a room sold')}
            />
          </Metric>
          <Metric icon={IconReceipt}>
            <Figure
              label={t('RevPAR')}
              value={<Money amount={rates.revPar} currency={currency} />}
              hint={t('Room revenue per room')}
            />
          </Metric>
        </>
      )}
    </div>
  );
};

const linkOf = (path: string, propertyId: string) => `/pms/${path}${propertySearch(propertyId)}`;

export const TodayFigures = ({ overview, propertyId }: Props) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  return (
    <Group title={t('Today')}>
      <FigureGrid className="grid-cols-2 sm:grid-cols-3">
        <Figure label={t('Arrivals due')} value={format.number(overview.arrivalsDue)} />
        <Figure label={t('Departures due')} value={format.number(overview.departuresDue)} />
        <Figure label={t('In house')} value={format.number(overview.inHouse)} />
        <Figure
          label={t('Pending reservations')}
          value={format.number(overview.pending)}
          tone={overview.pending > 0 ? 'warning' : 'default'}
        />
        <Figure
          label={t('Without a room')}
          to={linkOf('front-desk', propertyId)}
          value={format.number(overview.unassigned)}
          tone={overview.unassigned > 0 ? 'warning' : 'default'}
        />
      </FigureGrid>
    </Group>
  );
};

export const Operations = ({ overview, propertyId }: Props) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { can } = useAccess();

  return (
    <Group title={t('Operations')}>
      <FigureGrid className="grid-cols-2">
        <Figure
          label={t('Housekeeping open')}
          to={linkOf('housekeeping', propertyId)}
          value={format.number(overview.housekeepingOpen)}
        />
        <Figure
          label={t('Maintenance open')}
          to={linkOf('maintenance', propertyId)}
          value={format.number(overview.maintenanceOpen)}
        />
        {overview.maintenanceOverdue > 0 && (
          <Figure
            label={t('Overdue maintenance')}
            to={linkOf('maintenance', propertyId)}
            value={format.number(overview.maintenanceOverdue)}
            tone="warning"
          />
        )}
        <OutstandingStats
          outstanding={overview.outstanding}
          currency={overview.currency}
          to={
            can('pms.report.view')
              ? `/pms/reports${propertySearch(propertyId)}&section=outstanding`
              : linkOf('folios', propertyId)
          }
        />
      </FigureGrid>
    </Group>
  );
};
