import {
  IconCashRegister,
  IconChartPie,
  IconChevronLeft,
  IconChevronRight,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, buttonVariants, Card, Skeleton, useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Money } from '~/components/Cells.tsx';
import { Figure, FigureGrid } from '~/components/Figures.tsx';
import { type ActiveProperty, ErrorText, PageContent, ScopedPage } from '~/components/Page.tsx';
import { addDays } from '@pms/api/dates';
import { useHotelToday, useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import {
  ByMethod,
  ByOutlet,
  OpenChecks,
  TopItems,
} from '@/restaurant/components/overview/OverviewGroups.tsx';
import { SalesByHour } from '@/restaurant/components/overview/SalesByHour.tsx';
import type { DaySummary } from '@/restaurant/types.ts';

/** The change from the day before, as a percent: "+12% on the day before". */
const Change = ({ now, before }: { now: number; before: number | undefined }) => {
  const { t } = useTranslation('pms');

  if (before === undefined) return null;

  if (!before) return now ? t('None the day before') : null;

  const percent = Math.round(((now - before) / before) * 100);

  return (
    <span className={percent < 0 ? 'text-destructive' : 'text-success-text'}>
      {t('{{change}} on the day before', { change: `${percent > 0 ? '+' : ''}${percent}%` })}
    </span>
  );
};

const Headline = ({ summary, before }: { summary: DaySummary; before?: DaySummary }) => {
  const { t } = useTranslation('pms');
  const { currency } = summary;
  const average = summary.checks ? Math.round(summary.sales / summary.checks) : 0;
  const perCover = summary.covers ? Math.round(summary.sales / summary.covers) : 0;

  return (
    <Card>
      <FigureGrid className="grid-cols-2 sm:grid-cols-4">
        <Figure
          label={t('Sales before tax')}
          value={<Money amount={summary.sales} currency={currency} />}
          hint={<Change now={summary.sales} before={before?.sales} />}
        />
        <Figure
          label={t('Closed checks')}
          value={summary.checks}
          hint={
            <>
              {t('Average check')} <Money amount={average} currency={currency} />
            </>
          }
        />
        <Figure
          label={t('Covers')}
          value={summary.covers}
          hint={
            <>
              {t('Per guest')} <Money amount={perCover} currency={currency} />
            </>
          }
        />
        <Figure
          label={t('Open now')}
          value={summary.openChecks}
          hint={<Money amount={summary.openTotal} currency={currency} />}
        />
      </FigureGrid>
    </Card>
  );
};

const DayPicker = ({ day, onChange }: { day: string; onChange: (day: string) => void }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  return (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('Day before')}
        onClick={() => onChange(addDays(day, -1))}
      >
        <IconChevronLeft />
      </Button>
      <span className="min-w-28 text-center text-sm font-medium">
        {format.date(`${day}T00:00:00`)}
      </span>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('Day after')}
        onClick={() => onChange(addDays(day, 1))}
      >
        <IconChevronRight />
      </Button>
    </div>
  );
};

const Overview = ({ property, day }: { property: ActiveProperty; day: string }) => {
  const summary = useQuery(
    orpc.check.summary.queryOptions({ input: { propertyId: property.id, day } }),
  );

  const before = useQuery(
    orpc.check.summary.queryOptions({ input: { propertyId: property.id, day: addDays(day, -1) } }),
  );

  if (summary.error) return <ErrorText error={summary.error} />;

  if (!summary.data) return <Skeleton className="h-96" />;

  return (
    <>
      <Headline summary={summary.data} before={before.data} />
      <div className="grid items-start gap-4 lg:grid-cols-3">
        <div className="flex min-w-0 flex-col gap-4 lg:col-span-2">
          <SalesByHour summary={summary.data} />
          <div className="grid items-start gap-4 sm:grid-cols-2">
            <TopItems summary={summary.data} />
            <ByOutlet summary={summary.data} />
          </div>
        </div>
        <div className="flex min-w-0 flex-col gap-4">
          <ByMethod summary={summary.data} />
          <OpenChecks propertyId={property.id} />
        </div>
      </div>
    </>
  );
};

/** The restaurants' day at a glance: what sold, what sold most, and what is open now. */
export const RestaurantOverviewPage = () => {
  const { t } = useTranslation('pms');
  const scope = useProperty();
  const today = useHotelToday(scope.property?.id);
  const [picked, setPicked] = useState<string>();
  const day = picked ?? today;

  return (
    <ScopedPage
      scope={scope}
      icon={IconChartPie}
      crumbs={[{ label: t('Restaurant overview') }]}
      actions={
        <>
          <DayPicker day={day} onChange={setPicked} />
          <Link to="/pms/pos" className={buttonVariants({ variant: 'default' })}>
            <IconCashRegister />
            {t('Point of sale')}
          </Link>
        </>
      }
    >
      {(property) => (
        <PageContent>
          <Overview key={property.id} property={property} day={day} />
        </PageContent>
      )}
    </ScopedPage>
  );
};
