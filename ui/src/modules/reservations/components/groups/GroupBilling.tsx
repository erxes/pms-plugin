import { daysBetween } from '@pms/api/dates';
import { PanelSection, useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { GroupDepositDraft } from './GroupDepositDraft.tsx';
import { GroupStage } from './GroupStage.tsx';
import type { GroupLines } from '@/reservations/hooks/useGroupLines.ts';
import type { GroupStageChoice } from '@/reservations/hooks/useGroupStage.ts';
import type { DayRange } from '~/components/DateRows.tsx';
import { Money } from '~/components/Cells.tsx';
import { RowSwitch } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';

export const useBilling = () => {
  const [deposit, setDeposit] = useState(false);
  const [master, setMaster] = useState(false);

  // A deposit is paid to the master folio, so asking for one keeps it on; staff's own choice
  // comes back when the deposit is off again.
  return { deposit, setDeposit, master: deposit || master, setMaster };
};

export const GroupBilling = ({
  group,
  billing,
  stage,
  mayConfirm,
}: {
  group: GroupLines;
  billing: ReturnType<typeof useBilling>;
  stage: GroupStageChoice;
  mayConfirm: boolean;
}) => {
  const { t } = useTranslation('pms');

  return (
    <PanelSection nested title={t('group-booking-billing', 'Billing and confirmation')}>
      <RowSwitch
        label={t('Master folio')}
        hint={t(
          'group-master-hint',
          'Bill room nights to the group. Each guest keeps a personal folio for extras.',
        )}
        icon={FIELD_ICONS.folio}
        checked={billing.master}
        disabled={billing.deposit}
        onCheckedChange={billing.setMaster}
      />
      <RowSwitch
        label={t('Require group deposit')}
        hint={t(
          'group-deposit-folio-hint',
          'The deposit is paid to the master folio, which also takes the room nights at check-in.',
        )}
        icon={FIELD_ICONS.amount}
        checked={billing.deposit}
        onCheckedChange={billing.setDeposit}
      />
      {billing.deposit && <GroupDepositDraft lines={group.lines} quotes={group.quotes} />}
      <GroupStage choice={stage} mayConfirm={mayConfirm} />
    </PanelSection>
  );
};

/** The group's size, nights and price, shown above the save button. */
export const GroupTotal = ({
  group,
  dates,
}: {
  group: Pick<GroupLines, 'lines' | 'quotes' | 'totals'>;
  dates: DayRange;
}) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const priced = group.lines.map((line) => ({ line, quote: group.quotes[line.id] }));
  const currency = priced[0]?.quote?.currency;

  const total =
    currency && priced.every(({ quote }) => quote?.currency === currency)
      ? priced.reduce((sum, { line, quote }) => sum + (quote?.amount ?? 0) * line.quantity, 0)
      : null;

  return (
    <div className="flex flex-wrap items-baseline justify-between gap-2 rounded-md bg-muted px-3 py-2 text-sm">
      <span>
        {t('group-size', '{{rooms}} rooms · {{guests}} guests', {
          rooms: format.number(group.totals.rooms),
          guests: format.number(group.totals.guests),
        })}
        {' · '}
        {t('group-nights', '{{count}} nights', {
          count: Math.max(0, daysBetween(dates.from, dates.to)),
        })}
      </span>
      <span className="font-semibold">
        {t('Total')}{' '}
        {currency && total !== null ? <Money amount={total} currency={currency} /> : '—'}
      </span>
    </div>
  );
};
