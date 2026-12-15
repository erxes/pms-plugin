import { IconChevronLeft, IconChevronRight, IconMoonStars } from '@tabler/icons-react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Button, Skeleton } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DayText, Money } from '~/components/Cells.tsx';
import { Figure, FigureGrid } from '~/components/Figures.tsx';
import { type ActiveProperty, ErrorText, PageContent, ScopedPage } from '~/components/Page.tsx';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { addDays } from '@pms/api/dates';
import { AuditChecks } from '@/days/components/AuditChecks.tsx';
import { AuditClose } from '@/days/components/AuditClose.tsx';
import type { Audit } from '@/days/types.ts';
import { DayShifts } from '@/reports/components/DayShifts.tsx';
import { useShiftsOn } from '@/shifts/hooks/useShift.ts';

const DayFigures = ({ audit }: { audit: Audit }) => {
  const { t } = useTranslation('pms');
  const { figures, currency } = audit;
  const money = (amount: number) => <Money amount={amount} currency={currency} />;

  return (
    <FigureGrid className="grid-cols-2 @3xl:grid-cols-4 @5xl:grid-cols-7">
      <Figure label={t('Sold')} value={`${figures.sold} / ${figures.rooms}`} />
      <Figure label={t('Room revenue')} value={money(figures.roomRevenue)} />
      <Figure label={t('Charged')} value={money(figures.revenue)} />
      <Figure label={t('Paid')} value={money(figures.paid)} />
      <Figure label={t('Arrivals')} value={figures.arrivals} />
      <Figure label={t('Departures')} value={figures.departures} />
      <Figure label={t('No-show')} value={figures.noShows} />
    </FigureGrid>
  );
};

const DayPicker = ({ audit, onPick }: { audit: Audit; onPick: (day: string) => void }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex items-center gap-1">
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('Previous day')}
        onClick={() => onPick(addDays(audit.day, -1))}
      >
        <IconChevronLeft aria-hidden />
      </Button>
      <h1 className="text-2xl font-semibold tracking-tight">
        <DayText value={audit.day} />
      </h1>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('Next day')}
        disabled={audit.day >= audit.today}
        onClick={() => onPick(addDays(audit.day, 1))}
      >
        <IconChevronRight aria-hidden />
      </Button>
    </div>
  );
};

const NightAudit = ({ property }: { property: ActiveProperty }) => {
  const [day, setDay] = useState<string>();
  const shiftsOn = useShiftsOn(property.id);

  const audit = useQuery({
    ...orpc.day.audit.queryOptions({ input: { propertyId: property.id, day } }),
    placeholderData: keepPreviousData,
  });

  return (
    <PageContent>
      <ErrorText error={audit.error} />
      {audit.isPending && <Skeleton className="h-56" />}
      {audit.data && (
        <div className="@container flex min-w-0 flex-col gap-4">
          <DayPicker audit={audit.data} onPick={setDay} />
          <div className="grid gap-4 items-start @4xl:grid-cols-3">
            <div className="@4xl:col-span-2">
              <AuditChecks checks={audit.data.checks} />
            </div>
            <AuditClose propertyId={property.id} audit={audit.data} />
          </div>
          <DayFigures audit={audit.data} />
          {shiftsOn && <DayShifts propertyId={property.id} day={audit.data.day} />}
        </div>
      )}
    </PageContent>
  );
};

/** The night audit: what still stands open at the end of a day, then closing it by hand. */
export const NightAuditPage = () => {
  const { t } = useTranslation('pms');
  const scope = useProperty();

  return (
    <ScopedPage scope={scope} icon={IconMoonStars} crumbs={[{ label: t('Night audit') }]}>
      {(property) => <NightAudit key={property.id} property={property} />}
    </ScopedPage>
  );
};
