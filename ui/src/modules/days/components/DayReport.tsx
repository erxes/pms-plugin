import { IconPrinter } from '@tabler/icons-react';
import { Badge, Button } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Money, Percent } from '~/components/Cells.tsx';
import { Figure, FigureGrid } from '~/components/Figures.tsx';
import { Section } from '~/components/Section.tsx';
import { useLabel } from '~/lib/format.ts';
import type { ActiveProperty } from '~/lib/scopedProperty.ts';
import { AuditNights } from '@/days/components/AuditNights.tsx';
import { useExceptionText } from '@/days/hooks/useAuditText.ts';
import { useDayPrint } from '@/days/hooks/useDayPrint.ts';
import { useDaySummary } from '@/days/hooks/useDaySummary.ts';
import type { Audit } from '@/days/types.ts';
import { DayShifts } from '@/reports/components/DayShifts.tsx';
import { ReportDownload } from '@/reports/components/ReportDownload.tsx';
import { useShiftsOn } from '@/shifts/hooks/useShift.ts';

const DayFigures = ({ audit }: { audit: Audit }) => {
  const { t } = useTranslation('pms');
  const { figures, currency } = audit;
  const money = (amount: number | null) => <Money amount={amount} currency={currency} />;

  return (
    <FigureGrid className="grid-cols-2 @3xl:grid-cols-4 @5xl:grid-cols-6">
      <Figure label={t('Sold')} value={`${figures.sold} / ${figures.rooms}`} />
      <Figure label={t('Overstays')} value={figures.overstays} />
      <Figure label={t('Occupancy')} value={<Percent value={figures.occupancy} />} />
      <Figure label={t('ADR')} value={money(figures.adr)} />
      <Figure label={t('RevPAR')} value={money(figures.revPar)} />
      <Figure label={t('Room revenue')} value={money(figures.roomRevenue)} />
      <Figure label={t('Restaurant, with tax')} value={money(figures.restaurant)} />
      <Figure label={t('Charged')} value={money(figures.revenue)} />
      <Figure label={t('Paid')} value={money(figures.paid)} />
      <Figure label={t('Arrivals')} value={figures.arrivals} />
      <Figure label={t('Departures')} value={figures.departures} />
      <Figure label={t('No-show')} value={figures.noShows} />
    </FigureGrid>
  );
};

/** The day's money against its source: room nights, restaurant checks, payments and cash. */
const Reconciliation = ({ audit }: { audit: Audit }) => {
  const { t } = useTranslation('pms');
  const methodName = useLabel();
  const { reconciliation, currency } = audit;

  if (!reconciliation) return null;

  const { rooms, restaurant, payments, cash } = reconciliation;

  const against = (label: string, amount: number) => (
    <>
      {label}: <Money amount={amount} currency={currency} />
    </>
  );

  return (
    <Section title={t('Reconciliation')}>
      <FigureGrid className="grid-cols-2 @3xl:grid-cols-4">
        <Figure
          label={t('Room charges posted')}
          value={<Money amount={rooms.posted} currency={currency} />}
          hint={against(t('By the rates'), rooms.expected)}
        />
        <Figure
          label={t('Restaurant to rooms, with tax')}
          value={<Money amount={restaurant.toRooms} currency={currency} />}
          hint={t('reconcile-checks', '{{count}} checks closed', { count: restaurant.checks })}
        />
        <Figure
          label={t('Restaurant bills paid')}
          value={<Money amount={restaurant.paid} currency={currency} />}
          hint={against(t('Billed, with tax'), restaurant.billed)}
        />
        <Figure
          label={t('Cash counted')}
          value={<Money amount={cash.counted} currency={currency} />}
          hint={against(t('Expected'), cash.expected)}
        />
        {payments.map((payment) => (
          <Figure
            key={payment.method}
            label={methodName(payment.method)}
            value={<Money amount={payment.recorded} currency={currency} />}
            hint={against(t('On cash shifts'), payment.onShifts)}
          />
        ))}
      </FigureGrid>
    </Section>
  );
};

/** What the close kept as it stood, each with its count or amount. */
const KeptExceptions = ({ audit }: { audit: Audit }) => {
  const { t } = useTranslation('pms');
  const text = useExceptionText();

  if (audit.exceptions.length === 0) return null;

  return (
    <Section title={t('Exceptions')}>
      <ul className="divide-y">
        {audit.exceptions.map((exception) => (
          <li key={exception.kind} className="flex flex-wrap items-center gap-2 px-4 py-2.5">
            <span className="min-w-0 flex-1 text-sm">{text(exception.kind).title}</span>
            {exception.count !== null && <Badge variant="warning">{exception.count}</Badge>}
            {exception.amount !== null && (
              <span className="text-sm tabular-nums text-warning-text">
                <Money amount={exception.amount} currency={audit.currency} />
              </span>
            )}
          </li>
        ))}
      </ul>
    </Section>
  );
};

/** A closed day's summary to take away: the CSV and the printed page. */
export const DayExport = ({ property, audit }: { property: ActiveProperty; audit: Audit }) => {
  const { t } = useTranslation('pms');
  const summary = useDaySummary();
  const print = useDayPrint(property);

  return (
    <>
      <ReportDownload
        name="night-audit"
        period={{ from: audit.day, to: audit.day }}
        rows={() => summary(audit)}
      />
      <Button type="button" size="sm" variant="outline" onClick={() => print(audit)}>
        <IconPrinter aria-hidden />
        {t('Print')}
      </Button>
    </>
  );
};

/**
 * A day's figures, its money against the source, each night's room charge and the cash shifts
 * opened on it: as they stand on an open day, as kept on a closed one. `kept` goes after the
 * reconciliation.
 */
export const DayNumbers = ({
  propertyId,
  audit,
  kept,
}: {
  propertyId: string;
  audit: Audit;
  kept?: ReactNode;
}) => {
  const { t } = useTranslation('pms');
  const shiftsOn = useShiftsOn(propertyId);

  return (
    <>
      <Section title={t('audit-figures', 'The day in numbers')}>
        <DayFigures audit={audit} />
      </Section>
      <Reconciliation audit={audit} />
      {kept}
      <AuditNights propertyId={propertyId} day={audit.day} currency={audit.currency} />
      {shiftsOn && <DayShifts propertyId={propertyId} day={audit.day} />}
    </>
  );
};

/** A closed day as it was kept: its numbers, with the exceptions the close kept. */
export const DayReport = ({ propertyId, audit }: { propertyId: string; audit: Audit }) => (
  <DayNumbers propertyId={propertyId} audit={audit} kept={<KeptExceptions audit={audit} />} />
);
