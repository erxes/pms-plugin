import { todayIn } from '@pms/api/dates';
import { useQuery } from '@tanstack/react-query';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { MOVEMENT_LABELS } from '@/drawer/constants.ts';
import { DrawerMovements } from '@/drawer/components/DrawerMovements.tsx';
import { DrawerMembers } from '@/drawer/components/DrawerMembers.tsx';
import { MovementHistory } from '@/drawer/components/MovementHistory.tsx';
import { DrawerFact, ShiftFacts, ShiftState } from '@/drawer/components/ShiftFacts.tsx';
import { Money } from '~/components/Cells.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useScopedProperty } from '~/lib/scopedProperty.ts';
import { orpc } from '~/orpc.ts';

type ReportShift = Outputs['drawer']['day']['shifts'][number];

const CashTotals = ({ totals, title }: { totals: ReportShift['totals']; title: string }) => {
  const { t } = useTranslation('pms');
  const { currency } = useScopedProperty();

  if (!totals.length) return null;

  return (
    <section className="space-y-2 border-t pt-3">
      <h4 className="text-sm font-semibold">{title}</h4>
      <dl className="grid gap-x-5 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
        {totals.map(({ kind, amount }) => (
          <DrawerFact key={kind} label={t(MOVEMENT_LABELS[kind])}>
            <Money amount={amount} currency={currency} />
          </DrawerFact>
        ))}
      </dl>
    </section>
  );
};

const DayShift = ({ shift }: { shift: ReportShift }) => {
  const { t } = useTranslation('pms');

  return (
    <article className="space-y-3 rounded-lg border bg-background p-3">
      <ShiftState shift={shift} />
      <ShiftFacts shift={shift} />
      <CashTotals
        totals={shift.totals.filter((total) => total.phase === 'shift')}
        title={t('Cash movements during the shift')}
      />
      <CashTotals
        totals={shift.totals.filter((total) => total.phase === 'handover')}
        title={t('Cash movements between shifts')}
      />
      <DrawerMovements entries={shift.corrections} title={t('Corrections after the count')} />
      <MovementHistory shift={shift} />
    </article>
  );
};

export const DrawerDay = ({ day }: { day: string }) => {
  const { t } = useTranslation('pms');
  const property = useScopedProperty();

  const report = useQuery(
    orpc.drawer.day.queryOptions({ input: { propertyId: property.id, day } }),
  );

  if (!report.data) {
    return report.error ? (
      <ErrorText
        error={report.error}
        onRetry={() => void report.refetch()}
        retrying={report.isFetching}
      />
    ) : (
      <Skeleton className="h-20" />
    );
  }

  const { shifts, trackingStartedAt } = report.data;
  const beforeTracking = !trackingStartedAt || day < todayIn(property.timezone, trackingStartedAt);

  return (
    <DrawerMembers members={report.data.members}>
      <section className="space-y-3">
        <h3 className="font-semibold">{t('Whole-shift figures')}</h3>
        {shifts.length ? (
          shifts.map((shift) => <DayShift key={shift.id} shift={shift} />)
        ) : (
          <p className="text-muted-foreground">
            {beforeTracking
              ? t('drawer-before-tracking', 'Cash drawer tracking had not started on this day.')
              : t('No reception shifts on this day')}
          </p>
        )}
        <ErrorText error={report.error} />
      </section>
    </DrawerMembers>
  );
};
