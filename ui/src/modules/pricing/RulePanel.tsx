import { IconArchive, IconCircleCheck, IconTrash } from '@tabler/icons-react';
import { matchQuery, useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  type TRecordDraftProps,
  type TRecordSlotProps,
  useConfirm,
  useRecordPanel,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ActionsMenu } from '~/components/Actions.tsx';
import type { PanelAction } from '~/components/Actions.tsx';
import { RowActionItems } from '~/components/RecordList.tsx';
import { Loaded, PanelTitle } from '~/components/Panel.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { RuleForm } from './RuleForm.tsx';

export const usePricingRule = (id: string) =>
  useQuery(orpc.pricingRule.get.queryOptions({ input: { id } }));

export const RuleTitle = ({ contentId }: TRecordSlotProps) => {
  const query = usePricingRule(contentId);

  return (
    <PanelTitle loading={query.isPending} error={query.error} status={query.data?.status}>
      {query.data?.name}
    </PanelTitle>
  );
};

export const RuleDetail = ({ contentId }: TRecordSlotProps) => {
  const { can } = useAccess();

  return (
    <Loaded query={usePricingRule(contentId)}>
      {(rule) => (
        <>
          <RecordNotes
            subject={{ type: 'pricing_rule', id: rule.id }}
            propertyId={rule.propertyId}
          />
          <RuleForm
            key={rule.updatedAt.toString()}
            rule={rule}
            currency={rule.currency}
            propertyId={rule.propertyId}
            readOnly={
              !can('pms.rate.manage') || (rule.status === 'active' && !can('pms.rate.publish'))
            }
          />
        </>
      )}
    </Loaded>
  );
};

export const RuleNew = ({ onCreated, onCancel, defaults }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const { property, properties } = useProperty();
  const scope = properties.find((hotel) => hotel.id === defaults.propertyId) ?? property;

  if (!scope) return <p className="p-3 text-sm">{t('Choose a property')}</p>;

  return (
    <RuleForm
      key={scope.id}
      propertyId={scope.id}
      currency={scope.currency}
      done={(rule) => onCreated(rule.id)}
      onCancel={onCancel}
    />
  );
};

const useRuleActions = (contentId: string): PanelAction[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const panel = useRecordPanel();
  const cache = useQueryClient();
  const { confirm } = useConfirm();
  const labels = useConfirmLabels();
  const { data: rule } = usePricingRule(contentId);
  const after = useAfterChange();
  const change = useMutation(orpc.pricingRule.update.mutationOptions(after));

  const remove = useMutation(
    orpc.pricingRule.remove.mutationOptions({
      onError: after.onError,
      onSuccess: () => {
        panel?.dismiss();

        // During the panel's exit animation its detail can still be subscribed.
        const removed = [
          orpc.pricingRule.get.key({ input: { id: contentId } }),
          orpc.pricingRule.preview.key({ input: { id: contentId } }),
          orpc.note.forRecord.key({
            input: { subject: { type: 'pricing_rule', id: contentId } },
          }),
        ];

        void cache.invalidateQueries({
          queryKey: orpc.key(),
          predicate: (query) => !removed.some((queryKey) => matchQuery({ queryKey }, query)),
        });
      },
    }),
  );

  if (!rule || !can('pms.rate.manage')) return [];
  const publish = can('pms.rate.publish');

  return [
    {
      label: t('Activate'),
      icon: IconCircleCheck,
      hidden: !publish || rule.status === 'active',
      onClick: () => change.mutate({ id: contentId, status: 'active' }),
    },
    {
      label: t('Archive'),
      icon: IconArchive,
      hidden: !publish || rule.status === 'archived',
      onClick: () => change.mutate({ id: contentId, status: 'archived' }),
    },
    {
      label: t('Remove'),
      icon: IconTrash,
      destructive: true,
      hidden: rule.status === 'active' && !publish,
      onClick: () => {
        void confirm({
          message: t('remove-pricing-rule', 'Remove {{name}}?', { name: rule.name }),
          options: labels,
        }).then(() => remove.mutate({ id: contentId }));
      },
    },
  ];
};

export const RuleActions = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');

  return <ActionsMenu label={t('Pricing rule actions')} actions={useRuleActions(contentId)} />;
};

export const RuleRowActions = ({ id }: { id: string }) => (
  <RowActionItems actions={useRuleActions(id)} />
);
