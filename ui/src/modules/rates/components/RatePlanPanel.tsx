import { RecordDescription } from '~/components/RecordDescription.tsx';
import { IconCircleCheck, IconCircleOff, IconPencilMinus } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { type TRecordDraftProps, type TRecordSlotProps, usePanelExpanded } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ActionsMenu } from '~/components/Actions.tsx';
import type { PanelAction } from '~/components/Actions.tsx';
import { RowActionItems } from '~/components/RecordList.tsx';
import { Loaded, PanelTitle } from '~/components/Panel.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { RatePlanForm } from './RatePlanForm.tsx';
import { useRatePlan } from '@/rates/hooks/useRatePlan.ts';
import { stringOf } from '~/lib/form.ts';
import { Translations } from '~/components/Translations.tsx';
import { DescribedTranslations } from '@pms/api/languages';

export const RatePlanTitle = ({ contentId }: TRecordSlotProps) => {
  const plan = useRatePlan(contentId);

  return (
    <PanelTitle loading={plan.isPending} error={plan.error} status={plan.data?.status}>
      {plan.data?.name}
    </PanelTitle>
  );
};

/** What the member may do to it, for its panel's menu and its row's menu. */
const useRatePlanActions = (contentId: string): PanelAction[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const plan = useRatePlan(contentId);
  const setStatus = useMutation(orpc.ratePlan.setStatus.mutationOptions(useAfterChange()));
  const status = plan.data?.status;

  if (!plan.data || !can('pms.rate.publish')) return [];

  const to = (next: 'draft' | 'active' | 'inactive') => ({
    hidden: status === next || setStatus.isPending,
    onClick: () => setStatus.mutate({ id: contentId, status: next }),
  });

  return [
    { label: t('Activate'), icon: IconCircleCheck, ...to('active') },
    { label: t('Deactivate'), icon: IconCircleOff, ...to('inactive') },
    { label: t('Move to draft'), icon: IconPencilMinus, ...to('draft') },
  ];
};

export const RatePlanActions = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');

  return <ActionsMenu label={t('Rate plan actions')} actions={useRatePlanActions(contentId)} />;
};

export const RatePlanRowActions = ({ id }: { id: string }) => (
  <RowActionItems actions={useRatePlanActions(id)} />
);

export const RatePlanDetail = ({ contentId }: TRecordSlotProps) => {
  const { can } = useAccess();
  const expanded = usePanelExpanded();

  return (
    <Loaded query={useRatePlan(contentId)}>
      {(plan) => (
        <>
          <RecordNotes subject={{ type: 'rate_plan', id: plan.id }} propertyId={plan.propertyId} />
          <RatePlanForm
            key={plan.updatedAt.toString()}
            plan={plan}
            hideDescription={expanded}
            readOnly={!can('pms.rate.manage')}
          />
        </>
      )}
    </Loaded>
  );
};

export const RatePlanNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => (
  <RatePlanForm
    propertyId={stringOf(defaults.propertyId)}
    onSaved={(plan) => onCreated(plan.id)}
    onCancel={onCancel}
  />
);

export const RatePlanDescription = ({ contentId }: TRecordSlotProps) => {
  const { can } = useAccess();
  const query = useRatePlan(contentId);
  const update = useMutation(orpc.ratePlan.update.mutationOptions(useAfterChange()));

  return (
    <Loaded query={query}>
      {(record) => (
        <RecordDescription
          key={record.updatedAt.toString()}
          value={record.description}
          save={
            can('pms.rate.manage')
              ? (description, onSuccess) =>
                  update.mutate({ id: contentId, description }, { onSuccess })
              : undefined
          }
          reset={update.reset}
          pending={update.isPending}
          error={update.error}
        />
      )}
    </Loaded>
  );
};

/** Its text in Mongolian and English, for the hotel site. */
export const RatePlanTranslationsTab = ({ contentId }: TRecordSlotProps) => {
  const { can } = useAccess();
  const query = useRatePlan(contentId);
  const update = useMutation(orpc.ratePlan.update.mutationOptions(useAfterChange()));

  return (
    <Loaded query={query}>
      {(record) => (
        <Translations
          key={record.updatedAt.toString()}
          value={record.translations}
          fields={['name', 'description']}
          schema={DescribedTranslations}
          save={
            can('pms.rate.manage')
              ? (translations, onSuccess) =>
                  update.mutate({ id: contentId, translations }, { onSuccess })
              : undefined
          }
          pending={update.isPending}
          error={update.error}
        />
      )}
    </Loaded>
  );
};
