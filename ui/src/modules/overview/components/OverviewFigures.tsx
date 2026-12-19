import { useAccess } from '~/lib/access.tsx';
import { useQuery } from '@tanstack/react-query';
import { Card, cn, listFilterQuery, useFormat } from 'erxes-ui';
import { createSerializer } from 'nuqs';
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
  const { day, rates, currency, today } = overview;

  return (
    <>
      <header className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
        <h1 className="text-xl leading-tight font-semibold wrap-anywhere">{propertyName}</h1>
        <time dateTime={today} className="text-sm text-muted-foreground">
          {format.date(`${today}T00:00:00`)}
        </time>
      </header>
      <Card className="min-w-0 overflow-hidden">
        <div className={cn('grid grid-cols-2', rates && '@4xl:grid-cols-4')}>
          <div className="border-e bg-primary/5 px-4 py-3">
            <Figure label={t('Occupancy')} value={<Percent value={day.occupancy} />}>
              {day.occupancy !== null && <Meter percent={day.occupancy} />}
            </Figure>
          </div>
          <div className="px-4 py-3">
            <Figure
              label={t('Rooms sold')}
              value={`${format.number(day.sold)} / ${format.number(day.available)}`}
              hint={t('rooms-of-total', {
                defaultValue: '{{rooms}} rooms, {{count}} out of order',
                rooms: format.number(day.rooms),
                count: day.outOfOrder,
              })}
            />
          </div>
          {rates && (
            <>
              <div className="border-e border-t px-4 py-3 @4xl:border-s @4xl:border-t-0">
                <Figure
                  label={t('Room revenue')}
                  value={<Money amount={rates.roomRevenue} currency={currency} />}
                />
              </div>
              <dl className="flex min-w-0 flex-col justify-center gap-2 border-t px-4 py-3 text-xs tabular-nums @4xl:border-t-0">
                <div className="@4xl:flex @4xl:flex-wrap @4xl:items-baseline @4xl:justify-between @4xl:gap-x-2">
                  <dt className="text-muted-foreground">{t('ADR')}</dt>
                  <dd className="font-semibold">
                    <Money amount={rates.adr} currency={currency} />
                  </dd>
                </div>
                <div className="@4xl:flex @4xl:flex-wrap @4xl:items-baseline @4xl:justify-between @4xl:gap-x-2">
                  <dt className="text-muted-foreground">{t('RevPAR')}</dt>
                  <dd className="font-semibold">
                    <Money amount={rates.revPar} currency={currency} />
                  </dd>
                </div>
              </dl>
            </>
          )}
        </div>
      </Card>
    </>
  );
};

const linkOf = (path: string, propertyId: string) => `/pms/${path}${propertySearch(propertyId)}`;

/** The front desk's arrivals, filtered to the bookings with no room yet. */
const withoutRoom = (desk: string) =>
  createSerializer(listFilterQuery)(`${desk}&queue=arrivals`, {
    advanced: { match: 'all', rules: [{ path: 'subject.roomNumber', op: 'not_exists' }] },
  });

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
      <FigureGrid className="grid-cols-2 gap-x-3 gap-y-3 @5xl:grid-cols-3">
        <Figure
          label={
            board.data
              ? t('Arrivals due')
              : t('overview-arrivals-due', 'Arrivals due, including overdue')
          }
          to={canSeeBookings ? `${desk}&queue=arrivals` : undefined}
          value={format.number(board.data?.arrivals.length ?? overview.arrivalsDue)}
        />
        <Figure
          label={t('Departures due')}
          to={canSeeBookings ? `${desk}&queue=departures` : undefined}
          value={format.number(overview.departuresDue)}
        />
        <Figure
          label={t('In house')}
          to={canSeeBookings ? `${desk}&queue=inHouse` : undefined}
          value={format.number(overview.inHouse)}
        />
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
          to={canSeeBookings ? withoutRoom(desk) : undefined}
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
