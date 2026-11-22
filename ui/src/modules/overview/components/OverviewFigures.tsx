import { type Icon, IconBed, IconChartBar, IconCoins, IconReceipt } from '@tabler/icons-react';
import { Card, cn, useFormat } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { Figure, FigureGrid, Group, Meter } from '~/components/Figures.tsx';
import { OutstandingStats } from '~/modules/overview/components/OutstandingStats.tsx';
import type { Outputs } from '~/lib/api.ts';

type Overview = Outputs['report']['overview'];

const Metric = ({ icon: Icon, children }: { icon: Icon; children: ReactNode }) => (
  <Card className="min-w-0">
    <div className="flex items-start gap-3 p-4">
      <div className="rounded-md bg-primary/10 p-2 text-primary-text">
        <Icon className="size-5" aria-hidden />
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  </Card>
);

/** Tonight's headline: how full the hotel is and, for who may see money, at what rate. */
export const Headline = ({ overview }: { overview: Overview }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { day, rates, currency } = overview;

  return (
    <div className={cn('grid gap-4 @lg:grid-cols-2', rates && '@4xl:grid-cols-4')}>
      <Metric icon={IconChartBar}>
        <Figure label={t('Occupancy')} value={`${format.number(day.occupancy)}%`}>
          <Meter percent={day.occupancy} />
        </Figure>
      </Metric>
      <Metric icon={IconBed}>
        <Figure
          label={t('Rooms sold')}
          value={`${format.number(day.sold)} / ${format.number(day.rooms)}`}
          hint={t('out-of-order-count', {
            defaultValue: '{{count}} out of order',
            count: day.outOfOrder,
          })}
        />
      </Metric>
      {rates && (
        <>
          <Metric icon={IconCoins}>
            <Figure
              label={t('ADR')}
              value={<Money amount={Math.round(rates.adr)} currency={currency} />}
              hint={t('Average rate of a room sold')}
            />
          </Metric>
          <Metric icon={IconReceipt}>
            <Figure
              label={t('RevPAR')}
              value={<Money amount={Math.round(rates.revPar)} currency={currency} />}
              hint={t('Room revenue per room')}
            />
          </Metric>
        </>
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
