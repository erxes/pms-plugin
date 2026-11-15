import { IconLayoutDashboard } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '../components/Cells.tsx';
import { type ActiveProperty, ErrorText, ScopedPage, Section, Stat } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Outputs } from '../lib/api.ts';
import { orpc } from '../orpc.ts';
import { TodayBoard } from './TodayBoard.tsx';

type Overview = Outputs['report']['overview'];

const Figures = ({ overview }: { overview: Overview }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { day, rates, outstanding, currency } = overview;

  return (
    <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
      <Stat label={t('Occupancy')} value={`${format.number(day.occupancy)}%`} />
      {rates && (
        <>
          <Stat
            label={t('ADR')}
            value={<Money amount={Math.round(rates.adr)} currency={currency} />}
          />
          <Stat
            label={t('RevPAR')}
            value={<Money amount={Math.round(rates.revPar)} currency={currency} />}
          />
        </>
      )}
      <Stat
        label={t('Rooms sold')}
        value={`${format.number(day.sold)} / ${format.number(day.rooms)}`}
        hint={t('out-of-order-count', {
          defaultValue: '{{count}} out of order',
          count: day.outOfOrder,
        })}
      />
      <Stat label={t('Arrivals due')} value={format.number(overview.arrivalsDue)} />
      <Stat label={t('Departures due')} value={format.number(overview.departuresDue)} />
      <Stat label={t('In house')} value={format.number(overview.inHouse)} />
      <Stat label={t('Pending reservations')} value={format.number(overview.pending)} />
      <Stat label={t('Without a room')} value={format.number(overview.unassigned)} />
      <Stat label={t('Housekeeping open')} value={format.number(overview.housekeepingOpen)} />
      <Stat label={t('Maintenance open')} value={format.number(overview.maintenanceOpen)} />
      {outstanding && (
        <Stat
          label={t('Outstanding balance')}
          value={<Money amount={Math.round(outstanding.balance)} currency={currency} />}
          hint={t('open-folios', { defaultValue: '{{count}} folios', count: outstanding.folios })}
        />
      )}
    </div>
  );
};

const RoomStates = ({ overview }: { overview: Overview }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  return (
    <Section title={t('Rooms today')}>
      <ul className="flex flex-wrap gap-3">
        {overview.roomStates.map((state) => (
          <li key={state.key} className="flex items-center gap-2 rounded-lg border px-3 py-2">
            <StatusBadge status={state.key} />
            <span className="text-sm font-semibold">{format.number(state.count)}</span>
          </li>
        ))}
      </ul>
    </Section>
  );
};

const Overview = ({ property }: { property: ActiveProperty }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();

  const overview = useQuery(
    orpc.report.overview.queryOptions({ input: { propertyId: property.id } }),
  );

  return (
    <div className="flex flex-col gap-8 p-4">
      <ErrorText error={overview.error} />
      {overview.isPending && <p className="text-sm text-muted-foreground">{t('Loading…')}</p>}
      {overview.data && <Figures overview={overview.data} />}
      {overview.data && <RoomStates overview={overview.data} />}
      {can('pms.reservation.view') && <TodayBoard propertyId={property.id} />}
    </div>
  );
};

export const OverviewPage = () => {
  const { t } = useTranslation('pms');

  return (
    <ScopedPage icon={IconLayoutDashboard} crumbs={[{ label: t('Overview') }]}>
      {(property) => <Overview key={property.id} property={property} />}
    </ScopedPage>
  );
};
