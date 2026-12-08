import { Badge, useMoney } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import type { Shift } from '@/drawer/types.ts';
import { DateTimeText, Money } from '~/components/Cells.tsx';
import { useDurationText } from '~/lib/format.ts';
import { useScopedProperty } from '~/lib/scopedProperty.ts';
import { DrawerMember } from './DrawerMembers.tsx';

export const DrawerFact = ({ label, children }: { label: string; children: ReactNode }) => (
  <div className="min-w-0">
    <dt className="text-xs text-muted-foreground">{label}</dt>
    <dd className="mt-1 flex min-h-5 flex-wrap items-center gap-1 text-sm wrap-anywhere">
      {children}
    </dd>
  </div>
);

export const Variance = ({ amount, currency }: { amount: number; currency: string }) => {
  const { t } = useTranslation('pms');
  const money = useMoney();
  const value = { amount: money(Math.abs(amount), currency) };

  if (amount === 0) return t('drawer-balanced', 'Balanced ({{amount}})', value);

  return (
    <span className="font-medium text-warning-text">
      {amount < 0
        ? t('drawer-short', 'Short by {{amount}}', value)
        : t('drawer-over', 'Over by {{amount}}', value)}
    </span>
  );
};

export const ShiftState = ({ shift }: { shift: Shift }) => {
  const { t } = useTranslation('pms');

  if (shift.acceptedAt) return <Badge variant="success">{t('Handover accepted')}</Badge>;

  if (shift.submittedAt) return <Badge variant="warning">{t('Awaiting the next shift')}</Badge>;

  return <Badge variant="info">{t('Shift in progress')}</Badge>;
};

/** A count stays with the member who signed it, even after a later correction. */
const SignedCount = ({ shift, incoming }: { shift: Shift; incoming?: boolean }) => {
  const { t } = useTranslation('pms');
  const { currency, timezone } = useScopedProperty();
  const expected = incoming ? shift.acceptedExpected : shift.expectedCash;
  const counted = incoming ? shift.acceptedCash : shift.countedCash;
  const reason = incoming ? shift.acceptReason : shift.varianceReason;
  const at = incoming ? shift.acceptedAt : shift.submittedAt;

  if (!at || expected === null || counted === null) return null;

  return (
    <section className="space-y-2 border-t pt-3">
      <h4 className="text-sm font-semibold">
        {incoming ? t('Cash received') : t('Cash handed over')}
      </h4>
      <dl className="grid gap-x-5 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
        <DrawerFact label={incoming ? t('Accepted by') : t('Handed over by')}>
          <DrawerMember id={incoming ? shift.acceptedBy : shift.submittedBy} />
          <DateTimeText value={at} timezone={timezone} />
        </DrawerFact>
        <DrawerFact label={t('Expected cash')}>
          <Money amount={expected} currency={currency} />
        </DrawerFact>
        <DrawerFact label={t('Counted cash')}>
          <Money amount={counted} currency={currency} />
        </DrawerFact>
        <DrawerFact label={t('Cash difference')}>
          <Variance amount={counted - expected} currency={currency} />
        </DrawerFact>
        {reason && <DrawerFact label={t('Reason for the difference')}>{reason}</DrawerFact>}
        {!incoming && shift.overrideReason && (
          <DrawerFact label={t('Reason for counting on behalf of the holder')}>
            {shift.overrideReason}
          </DrawerFact>
        )}
        {!incoming && shift.note && (
          <DrawerFact label={t('Note for the next shift')}>{shift.note}</DrawerFact>
        )}
      </dl>
    </section>
  );
};

export const ShiftFacts = ({ shift }: { shift: Shift }) => {
  const { t } = useTranslation('pms');
  const { currency, timezone } = useScopedProperty();
  const duration = useDurationText();

  const elapsed =
    shift.acceptedAt && shift.submittedAt
      ? duration(Math.floor((shift.acceptedAt.getTime() - shift.submittedAt.getTime()) / 60_000)) ||
        t('Less than a minute')
      : null;

  return (
    <div className="space-y-3">
      <dl className="grid gap-x-5 gap-y-2 sm:grid-cols-2 lg:grid-cols-4">
        <DrawerFact label={t('Drawer holder')}>
          <DrawerMember id={shift.holderId} />
        </DrawerFact>
        <DrawerFact label={t('Shift started')}>
          <DateTimeText value={shift.openedAt} timezone={timezone} />
        </DrawerFact>
        <DrawerFact label={t('Opening cash')}>
          <Money amount={shift.openingCash} currency={currency} />
        </DrawerFact>
        {!shift.submittedAt && (
          <DrawerFact label={t('Expected cash')}>
            <Money amount={shift.balance} currency={currency} />
          </DrawerFact>
        )}
      </dl>
      <SignedCount shift={shift} />
      {shift.submittedAt && (
        <dl className="grid gap-x-5 gap-y-2 border-t pt-3 sm:grid-cols-2">
          <DrawerFact label={t('Time between shifts')}>
            <DateTimeText value={shift.submittedAt} timezone={timezone} />
            <span>–</span>
            {shift.acceptedAt ? (
              <>
                <DateTimeText value={shift.acceptedAt} timezone={timezone} />
                <span className="text-muted-foreground">({elapsed})</span>
              </>
            ) : (
              t('Awaiting acceptance')
            )}
          </DrawerFact>
          {!shift.acceptedAt && (
            <DrawerFact label={t('Expected cash for the next shift')}>
              <Money amount={shift.balance} currency={currency} />
            </DrawerFact>
          )}
        </dl>
      )}
      <SignedCount shift={shift} incoming />
    </div>
  );
};
