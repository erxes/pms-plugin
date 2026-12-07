import { IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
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
import { RestrictionDates } from '@/rates/components/RestrictionDates.tsx';
import { RestrictionForm } from '@/rates/components/RestrictionForm.tsx';

const useRestriction = (id: string) =>
  useQuery(orpc.restriction.get.queryOptions({ input: { id } }));

export const RestrictionTitle = ({ contentId }: TRecordSlotProps) => {
  const query = useRestriction(contentId);

  return (
    <PanelTitle loading={query.isPending} error={query.error}>
      {query.data && <RestrictionDates restriction={query.data} />}
    </PanelTitle>
  );
};

export const RestrictionDetail = ({ contentId }: TRecordSlotProps) => {
  const { can } = useAccess();

  return (
    <Loaded query={useRestriction(contentId)}>
      {(restriction) => (
        <>
          <RecordNotes
            subject={{ type: 'rate_restriction', id: restriction.id }}
            propertyId={restriction.propertyId}
          />
          <RestrictionForm
            key={restriction.updatedAt.toString()}
            restriction={restriction}
            propertyId={restriction.propertyId}
            readOnly={!can('pms.rate.manage')}
          />
        </>
      )}
    </Loaded>
  );
};

export const RestrictionNew = ({ onCreated, onCancel, defaults }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const { property, properties } = useProperty();
  const scope = properties.find((hotel) => hotel.id === defaults.propertyId) ?? property;

  if (!scope) return <p className="p-3 text-sm">{t('Choose a property')}</p>;

  return (
    <RestrictionForm
      key={scope.id}
      propertyId={scope.id}
      done={(restriction) => onCreated(restriction.id)}
      onCancel={onCancel}
    />
  );
};

/** What the member may do to it, for its panel's menu and its row's menu. */
const useRestrictionActions = (contentId: string): PanelAction[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const panel = useRecordPanel();
  const { confirm } = useConfirm();
  const labels = useConfirmLabels();
  const { data: restriction } = useRestriction(contentId);

  const remove = useMutation(
    orpc.restriction.remove.mutationOptions(useAfterChange(() => panel?.dismiss())),
  );

  if (!restriction || !can('pms.rate.manage')) return [];

  return [
    {
      label: t('Remove'),
      icon: IconTrash,
      destructive: true,
      onClick: () => {
        void confirm({
          message: t('remove-restriction', 'Remove this restriction?'),
          options: labels,
        }).then(() => remove.mutate({ id: contentId }));
      },
    },
  ];
};

export const RestrictionActions = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');

  return (
    <ActionsMenu label={t('Restriction actions')} actions={useRestrictionActions(contentId)} />
  );
};

export const RestrictionRowActions = ({ id }: { id: string }) => (
  <RowActionItems actions={useRestrictionActions(id)} />
);
