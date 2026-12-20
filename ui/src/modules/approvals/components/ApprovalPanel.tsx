import { IconCheck, IconGavel, IconShieldCheck, IconX } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import type { TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type DetailAction, WithActions } from '~/components/Actions.tsx';
import { DateTimeText, Money } from '~/components/Cells.tsx';
import {
  DetailRow,
  DetailSection,
  Loaded,
  PanelForm,
  PanelTitle,
  RowTextarea,
} from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { text } from '~/lib/form.ts';
import { useAfterChange, useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { Requester } from '@/approvals/components/Requester.tsx';
import { useApproval } from '@/approvals/hooks/useApproval.ts';
import type { ApprovalRecord } from '@/approvals/types.ts';
import { useKindName } from '@/approvals/utils/kinds.ts';

type Props = { approval: ApprovalRecord };

export const ApprovalTitle = ({ contentId }: TRecordSlotProps) => {
  const query = useApproval(contentId);
  const kindName = useKindName();

  return (
    <PanelTitle loading={query.isPending} error={query.error} status={query.data?.status}>
      {query.data && `${kindName(query.data.kind)} · ${query.data.label}`}
    </PanelTitle>
  );
};

const RejectForm = ({ approval, done }: Props & { done: () => void }) => {
  const { t } = useTranslation('pms');
  const reject = useMutation(orpc.approval.reject.mutationOptions(useAfterSave(done)));

  return (
    <PanelForm
      save={(form) => reject.mutate({ id: approval.id, reason: text(form, 'reason') })}
      onCancel={done}
      pending={reject.isPending}
      error={reject.error}
      submit={t('Reject')}
    >
      <RowTextarea
        label={t('Rejection reason')}
        icon={FIELD_ICONS.note}
        name="reason"
        required
        rows={3}
      />
    </PanelForm>
  );
};

/**
 * Another member with the right approves or rejects a pending request, or its own member when
 * nobody else in the property may. Approving one left processing, by a failure halfway, is the
 * same member's to finish.
 */
const useDecision = (approval: ApprovalRecord): DetailAction[] => {
  const { t } = useTranslation('pms');
  const { userId, can } = useAccess();
  const approve = useMutation(orpc.approval.approve.mutationOptions(useAfterChange()));

  const decides =
    can('pms.approval.decide') &&
    userId !== null &&
    (userId !== approval.requestedBy || approval.selfApprovable) &&
    (approval.status === 'pending' ||
      (approval.status === 'processing' && approval.decidedBy === userId));

  return [
    {
      key: 'approve',
      label: t('Approve and apply'),
      icon: IconCheck,
      hidden: !decides || approve.isPending,
      run: () => approve.mutate({ id: approval.id }),
    },
    {
      key: 'reject',
      label: t('Reject'),
      icon: IconX,
      hidden: !decides || approval.status !== 'pending',
      form: (done) => <RejectForm approval={approval} done={done} />,
    },
  ];
};

const Request = ({ approval }: Props) => {
  const { t } = useTranslation('pms');
  const kindName = useKindName();

  return (
    <DetailSection title={t('Request')} icon={IconShieldCheck}>
      <DetailRow label={t('Kind')} icon={FIELD_ICONS.type}>
        {kindName(approval.kind)}
      </DetailRow>
      {approval.amount > 0 && (
        <DetailRow label={t('Amount')} icon={FIELD_ICONS.amount}>
          <Money amount={approval.amount} currency={approval.currency} />
        </DetailRow>
      )}
      <DetailRow label={t('Reason')} icon={FIELD_ICONS.note}>
        {approval.reason}
      </DetailRow>
      <DetailRow label={t('Requested by')} icon={FIELD_ICONS.member}>
        <Requester id={approval.requestedBy} />
      </DetailRow>
      <DetailRow label={t('Requested')} icon={FIELD_ICONS.date}>
        <DateTimeText value={approval.createdAt} propertyId={approval.propertyId} />
      </DetailRow>
    </DetailSection>
  );
};

const Decision = ({ approval }: Props) => {
  const { t } = useTranslation('pms');

  if (approval.decidedBy === null) return null;

  return (
    <DetailSection title={t('Decision')} icon={IconGavel}>
      <DetailRow label={t('Decided by')} icon={FIELD_ICONS.member}>
        <Requester id={approval.decidedBy} />
      </DetailRow>
      <DetailRow label={t('Decided')} icon={FIELD_ICONS.date}>
        <DateTimeText value={approval.decidedAt} propertyId={approval.propertyId} />
      </DetailRow>
      {approval.decisionReason && (
        <DetailRow label={t('Rejection reason')} icon={FIELD_ICONS.note}>
          {approval.decisionReason}
        </DetailRow>
      )}
    </DetailSection>
  );
};

const Detail = ({ approval }: Props) => (
  <WithActions actions={useDecision(approval)}>
    <Request approval={approval} />
    <Decision approval={approval} />
  </WithActions>
);

/** A request to refund, void, discount or change a rate above the property's limit. */
export const ApprovalDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useApproval(contentId)}>{(approval) => <Detail approval={approval} />}</Loaded>
);
