import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { GroupDepositDraft } from './GroupDepositDraft.tsx';
import { GroupStage } from './GroupStage.tsx';
import type { Billing } from '@/reservations/hooks/useBilling.ts';
import type { GroupLines } from '@/reservations/hooks/useGroupLines.ts';
import type { GroupStageChoice } from '@/reservations/hooks/useGroupStage.ts';
import { RowSwitch } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';

export const GroupBilling = ({
  group,
  billing,
  stage,
  mayConfirm,
  deadlineDays,
}: {
  group: GroupLines;
  billing: Billing;
  stage: GroupStageChoice;
  mayConfirm: boolean;
  deadlineDays: { from: string; to: string };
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
      <GroupStage choice={stage} mayConfirm={mayConfirm} deadlineDays={deadlineDays} />
    </PanelSection>
  );
};
