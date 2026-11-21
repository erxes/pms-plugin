import { IconBed, IconChartBar } from '@tabler/icons-react';
import { Card, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { Figure, FigureGrid, Group, Meter } from '~/components/Figures.tsx';
import { OutstandingStats } from '~/modules/overview/components/OutstandingStats.tsx';
import type { Outputs } from '~/lib/api.ts';

type Overview = Outputs['report']['overview'];

/** Tonight's headline: how full the hotel is and, for who may see money, at what rate. */
export const Headline = ({ overview }: { overview: Overview }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { day, rates, currency } = overview;

  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      <Card>
        <div className="p-4">
          <IconChartBar className="mb-2 size-5 text-primary-text" aria-hidden />
          <Figure label={t('Occupancy')} value={`${format.number(day.occupancy)}%`}>
            <Meter percent={day.occupancy} />
          </Figure>
        </div>
      </Card>
      <Card>
        <div className="p-4">
          <IconBed className="mb-2 size-5 text-muted-foreground" aria-hidden />
          <Figure
            label={t('Rooms sold')}
            value={`${format.number(day.sold)} / ${format.number(day.rooms)}`}
            hint={t('out-of-order-count', {
              defaultValue: '{{count}} out of order',
              count: day.outOfOrder,
            })}
          />
        </div>
      </Card>
      {rates && (
        <Card className="md:col-span-2">
          <div className="@container p-4">
            <div className="grid gap-4 @sm:grid-cols-2">
              <Figure
                label={t('ADR')}
                value={<Money amount={Math.round(rates.adr)} currency={currency} />}
                hint={t('Average rate of a room sold')}
              />
              <Figure
                label={t('RevPAR')}
                value={<Money amount={Math.round(rates.revPar)} currency={currency} />}
                hint={t('Room revenue per room')}
              />
            </div>
          </div>
        </Card>
      )}
    </div>
  );
};

export const TodayFigures = ({ overview }: { overview: Overview }) => {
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
          value={format.number(overview.unassigned)}
          tone={overview.unassigned > 0 ? 'warning' : 'default'}
        />
      </FigureGrid>
    </Group>
  );
};

export const Operations = ({ overview }: { overview: Overview }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  return (
    <Group title={t('Operations')}>
      <FigureGrid className="grid-cols-2">
        <Figure label={t('Housekeeping open')} value={format.number(overview.housekeepingOpen)} />
        <Figure label={t('Maintenance open')} value={format.number(overview.maintenanceOpen)} />
        <OutstandingStats outstanding={overview.outstanding} currency={overview.currency} />
      </FigureGrid>
    </Group>
  );
};
