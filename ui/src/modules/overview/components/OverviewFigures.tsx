import { useAccess } from '~/lib/access.tsx';
import { useQuery } from '@tanstack/react-query';
import { Card, cn, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money, Percent } from '~/components/Cells.tsx';
import { Figure, FigureGrid, Group, Meter } from '~/components/Figures.tsx';
import { OutstandingStats } from '~/modules/overview/components/OutstandingStats.tsx';
import type { Outputs } from '~/lib/api.ts';
import { propertySearch } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';

type Overview = Outputs['report']['overview'];

interface Props {
  overview: Overview;
  propertyId: string;
}

export const Headline = ({
  overview,
  propertyName,
}: {
  overview: Overview;
  propertyName: string;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { day, rates, currency, roomStates, today } = overview;
  const occupied = roomStates.find(({ key }) => key === 'occupied')?.count ?? 0;

  return (
    <Card className="min-w-0 overflow-hidden">
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 border-b bg-muted/40 px-5 py-4">
        <h1 className="text-xl font-semibold wrap-anywhere">{propertyName}</h1>
        <time dateTime={today} className="text-sm text-muted-foreground">
          {format.date(`${today}T00:00:00`)}
        </time>
      </header>
      <FigureGrid className={cn('grid-cols-2 p-5', rates ? '@3xl:grid-cols-4' : '@xl:grid-cols-3')}>
        <Figure label={t('Total rooms')} value={format.number(day.rooms)} />
        <Figure
          label={t('overview-occupied-rooms', 'Occupied rooms now')}
          value={format.number(occupied)}
        />
        <Figure
          label={t('Occupancy')}
          value={<Percent value={day.occupancy} />}
          hint={t('overview-sold-rooms', '{{sold}} sold / {{available}} available', {
            sold: format.number(day.sold),
            available: format.number(day.available),
          })}
        >
          {day.occupancy !== null && <Meter percent={day.occupancy} />}
        </Figure>
        {rates && (
          <Figure
            label={t('Room revenue')}
            value={<Money amount={rates.roomRevenue} currency={currency} />}
          />
        )}
      </FigureGrid>
      {rates && (
        <dl className="flex flex-wrap gap-x-6 gap-y-2 border-t px-5 py-3 text-sm tabular-nums">
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-muted-foreground">{t('ADR')}</dt>
            <dd className="font-medium">
              <Money amount={rates.adr} currency={currency} />
            </dd>
          </div>
          <div className="flex flex-wrap gap-x-2">
            <dt className="text-muted-foreground">{t('RevPAR')}</dt>
            <dd className="font-medium">
              <Money amount={rates.revPar} currency={currency} />
            </dd>
          </div>
        </dl>
      )}
    </Card>
  );
};

const linkOf = (path: string, propertyId: string) => `/pms/${path}${propertySearch(propertyId)}`;

export const TodayFigures = ({ overview, propertyId }: Props) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { can } = useAccess();
  const canSeeBookings = can('pms.reservation.view');

  const board = useQuery({
    ...orpc.stay.board.queryOptions({ input: { propertyId } }),
    enabled: canSeeBookings,
  });

  const desk = linkOf('front-desk', propertyId);

  return (
    <Group title={t('Today')}>
      <FigureGrid className="grid-cols-2 @xl:grid-cols-3">
        <Figure
          label={
            board.data
              ? t('Arrivals')
              : t('overview-arrivals-due', 'Arrivals due, including overdue')
          }
          to={canSeeBookings ? `${desk}&queue=arrivals` : undefined}
          value={format.number(board.data?.arrivals.length ?? overview.arrivalsDue)}
        />
        <Figure label={t('Departures due')} value={format.number(overview.departuresDue)} />
        <Figure label={t('In house')} value={format.number(overview.inHouse)} />
        {board.data && board.data.overdue.length > 0 && (
          <Figure
            label={t('Overdue arrivals')}
            to={`${desk}&queue=overdue`}
            value={format.number(board.data.overdue.length)}
            tone="warning"
          />
        )}
        <Figure
          label={t('Pending reservations')}
          value={format.number(overview.pending)}
          tone={overview.pending > 0 ? 'warning' : 'default'}
        />
        <Figure
          label={t('Without a room')}
          to={canSeeBookings ? `${desk}&queue=arrivals&rooms=unassigned` : undefined}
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
