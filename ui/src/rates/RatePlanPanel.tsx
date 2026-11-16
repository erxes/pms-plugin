import { IconCircleCheck, IconCircleOff, IconPencilMinus } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import type { TRecordDraftProps, TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ActionsMenu, Loaded, PanelTitle } from '../components/Panel.tsx';
import { useAccess } from '../lib/access.tsx';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { RatePlanForm } from './RatePlanForm.tsx';
import { useRatePlan } from './ratePlanRecord.ts';

export const RatePlanTitle = ({ contentId }: TRecordSlotProps) => {
  const plan = useRatePlan(contentId);

  return (
    <PanelTitle loading={plan.isPending} error={plan.error} status={plan.data?.status}>
      {plan.data?.name}
    </PanelTitle>
  );
};

export const RatePlanActions = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const plan = useRatePlan(contentId);
  const setStatus = useMutation(orpc.ratePlan.setStatus.mutationOptions(useAfterChange()));
  const status = plan.data?.status;

  if (!plan.data || !can('pms.rate.publish')) return null;

  const to = (next: 'draft' | 'active' | 'inactive') => ({
    hidden: status === next || setStatus.isPending,
    onClick: () => setStatus.mutate({ id: contentId, status: next }),
  });

  return (
    <ActionsMenu
      label={t('Rate plan actions')}
      actions={[
        { label: t('Activate'), icon: IconCircleCheck, ...to('active') },
        { label: t('Deactivate'), icon: IconCircleOff, ...to('inactive') },
        { label: t('Move to draft'), icon: IconPencilMinus, ...to('draft') },
      ]}
    />
  );
};

export const RatePlanDetail = ({ contentId }: TRecordSlotProps) => {
  const { can } = useAccess();

  return (
    <Loaded query={useRatePlan(contentId)}>
      {(plan) => (
        <RatePlanForm
          key={plan.updatedAt.toString()}
          plan={plan}
          readOnly={!can('pms.rate.manage')}
        />
      )}
    </Loaded>
  );
};

export const RatePlanNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => (
  <RatePlanForm
    propertyId={typeof defaults.propertyId === 'string' ? defaults.propertyId : undefined}
    onSaved={(plan) => onCreated(plan.id)}
    onCancel={onCancel}
  />
);
