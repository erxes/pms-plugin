import { IconBed, IconChartBar } from '@tabler/icons-react';
import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { Figure, FigureGrid, Group, Meter } from '~/components/Figures.tsx';
import { OutstandingStats } from '~/components/OutstandingStats.tsx';
import type { Outputs } from '~/lib/api.ts';

type Overview = Outputs['report']['overview'];

/** Tonight's headline: how full the hotel is and, for who may see money, at what rate. */
export const Headline = ({ overview }: { overview: Overview }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { day, rates, currency } = overview;

  return (
    <div className="grid gap-3 md:grid-cols-2 xl:grid-cols-4">
      <div className="rounded-xl bg-primary/10 p-4 ring-1 ring-primary/20">
        <div className="mb-2 flex items-center gap-2 text-primary">
          <IconChartBar className="size-5" aria-hidden />
        </div>
        <Figure label={t('Occupancy')} value={`${format.number(day.occupancy)}%`}>
          <Meter percent={day.occupancy} />
        </Figure>
      </div>
      <div className="rounded-xl bg-background p-4 ring-1 ring-border">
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
      {rates && (
        <div className="grid grid-cols-2 gap-4 rounded-xl bg-background p-4 ring-1 ring-border md:col-span-2">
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
