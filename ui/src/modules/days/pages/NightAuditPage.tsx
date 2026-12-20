import {
  IconAlertCircle,
  IconCalendarExclamation,
  IconChartBar,
  IconMoonStars,
} from '@tabler/icons-react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { Alert, Button, Skeleton, useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DateTimeText, DayText, Money, Percent } from '~/components/Cells.tsx';
import { DayBar } from '~/components/DayBar.tsx';
import { Figure, FigureGrid, Group } from '~/components/Figures.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { type ActiveProperty, ErrorText, ScopedPage } from '~/components/Page.tsx';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { AuditChecks } from '@/days/components/AuditChecks.tsx';
import { AuditClose } from '@/days/components/AuditClose.tsx';
import { AuditExceptions, AuditReconciliation } from '@/days/components/AuditExceptions.tsx';
import { AuditNights } from '@/days/components/AuditNights.tsx';
import { DaySummary } from '@/days/components/DaySummary.tsx';
import { useCheckText } from '@/days/hooks/useAuditText.ts';
import type { Audit } from '@/days/types.ts';
import { DayShifts } from '@/reports/components/DayShifts.tsx';
import { useShiftsOn } from '@/shifts/hooks/useShift.ts';

const DayFigures = ({ audit }: { audit: Audit }) => {
  const { t } = useTranslation('pms');
  const { figures, currency } = audit;
  const money = (amount: number | null) => <Money amount={amount} currency={currency} />;

  return (
    <Group title={t('audit-figures', 'The day in numbers')} icon={IconChartBar}>
      <FigureGrid className="grid-cols-2 @3xl:grid-cols-4 @5xl:grid-cols-6">
        <Figure label={t('Sold')} value={`${figures.sold} / ${figures.rooms}`} />
        <Figure label={t('Overstays')} value={figures.overstays} />
        <Figure label={t('Occupancy')} value={<Percent value={figures.occupancy} />} />
        <Figure label={t('ADR')} value={money(figures.adr)} />
        <Figure label={t('RevPAR')} value={money(figures.revPar)} />
        <Figure label={t('Room revenue')} value={money(figures.roomRevenue)} />
        <Figure label={t('Restaurant')} value={money(figures.restaurant)} />
        <Figure label={t('Charged')} value={money(figures.revenue)} />
        <Figure label={t('Paid')} value={money(figures.paid)} />
        <Figure label={t('Arrivals')} value={figures.arrivals} />
        <Figure label={t('Departures')} value={figures.departures} />
        <Figure label={t('No-show')} value={figures.noShows} />
      </FigureGrid>
    </Group>
  );
};

/**
 * The audited day and the way to any earlier one or back to the business day, the first still
 * open, which is the last to pick; a closed day's summary to download or print.
 */
const AuditDay = ({ audit, onPick }: { audit: Audit; onPick: (day: string) => void }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
      <h1 className="text-2xl font-semibold tracking-tight">
        <DayText value={audit.day} />
      </h1>
      <DayBar
        day={audit.day}
        today={audit.nextDay}
        last={audit.nextDay}
        todayLabel={t('Business day')}
        setDay={onPick}
      />
      {audit.close && (
        <div className="ml-auto">
          <DaySummary audit={audit} />
        </div>
      )}
    </div>
  );
};

/** How many ended days are still open, with the way to the first of them. */
const BehindNotice = ({ audit, onPick }: { audit: Audit; onPick: (day: string) => void }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();

  if (audit.behind === 0) return null;

  return (
    <Alert>
      <IconCalendarExclamation aria-hidden />
      <Alert.Title>
        {audit.behind === 1
          ? t('audit-behind-one', 'The business date is 1 day behind')
          : t('audit-behind', 'The business date is {{count}} days behind', {
              count: audit.behind,
            })}
      </Alert.Title>
      <Alert.Description>
        <div className="flex flex-wrap items-center gap-2">
          {t('audit-behind-hint', 'Close each day in order, from the first still open.')}
          {audit.day !== audit.nextDay && (
            <Button variant="outline" size="sm" onClick={() => onPick(audit.nextDay)}>
              {t('audit-go-next', 'Go to {{day}}', {
                day: format.date(`${audit.nextDay}T00:00:00`),
              })}
            </Button>
          )}
        </div>
      </Alert.Description>
    </Alert>
  );
};

/** The last attempt at closing the day, when it failed: who tried, when, and the checks that stood. */
const FailedClose = ({ propertyId, audit }: { propertyId: string; audit: Audit }) => {
  const { t } = useTranslation('pms');
  const checkText = useCheckText();
  const [last] = audit.attempts;

  if (audit.locked || !last || last.closed) return null;

  const reasons = last.reasons.map((check) => checkText(check.kind).title).join(', ');

  return (
    <Alert variant="destructive">
      <IconAlertCircle aria-hidden />
      <Alert.Title>
        {last.attemptedBy
          ? t('audit-failed', 'Close failed: {{reasons}}', { reasons })
          : t('audit-failed-automatically', 'Automatic close failed: {{reasons}}', { reasons })}
      </Alert.Title>
      <Alert.Description>
        {last.attemptedBy && (
          <>
            <MemberName id={last.attemptedBy} />
            {' · '}
          </>
        )}
        <DateTimeText value={last.createdAt} propertyId={propertyId} />
      </Alert.Description>
    </Alert>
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
    <div className="@container flex min-w-0 flex-col gap-4 p-4 sm:p-6">
      <ErrorText error={audit.error} />
      {audit.isPending && <Skeleton className="h-56" />}
      {audit.data && (
        <>
          <AuditDay audit={audit.data} onPick={setDay} />
          <BehindNotice audit={audit.data} onPick={setDay} />
          <FailedClose propertyId={property.id} audit={audit.data} />
          <div className="grid gap-4 items-start @4xl:grid-cols-3">
            <div className="flex min-w-0 flex-col gap-4 @4xl:col-span-2">
              {!audit.data.locked && <AuditChecks checks={audit.data.checks} />}
              <AuditExceptions audit={audit.data} />
            </div>
            <div className="@4xl:sticky @4xl:top-4">
              <AuditClose propertyId={property.id} audit={audit.data} />
            </div>
          </div>
          <DayFigures audit={audit.data} />
          <AuditNights propertyId={property.id} audit={audit.data} />
          <AuditReconciliation audit={audit.data} />
          {shiftsOn && <DayShifts propertyId={property.id} day={audit.data.day} />}
        </>
      )}
    </div>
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
