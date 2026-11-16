import { useMutation, useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { PanelForm, RowInput, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { text } from '~/lib/form.ts';
import { fromAmountInput } from 'erxes-ui';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { OrderRecord } from './OrderForm.tsx';

interface FormProps {
  order: OrderRecord;
  done: () => void;
}

export const useCurrency = (order: OrderRecord) =>
  useQuery(orpc.property.get.queryOptions({ input: { id: order.propertyId } })).data?.currency;

export const CompleteForm = ({ order, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const currency = useCurrency(order) ?? '';
  const complete = useMutation(orpc.maintenance.complete.mutationOptions(useAfterChange(done)));

  const save = (form: FormData) => {
    const cost = text(form, 'cost');

    complete.mutate({
      id: order.id,
      resolution: text(form, 'resolution'),
      costAmount: cost ? fromAmountInput(cost, currency) : null,
      costReference: text(form, 'costReference'),
    });
  };

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={complete.isPending}
      error={complete.error}
      submit={t('Complete')}
    >
      <RowTextarea
        label={t('What was done')}
        icon={FIELD_ICONS.description}
        name="resolution"
        rows={3}
      />
      <RowInput
        label={currency ? `${t('Cost')} (${currency})` : t('Cost')}
        icon={FIELD_ICONS.amount}
        name="cost"
        type="number"
        min={0}
        step="0.01"
      />
      <RowInput
        label={t('Reference')}
        hint={t('reference-hint', 'Invoice or order number')}
        icon={FIELD_ICONS.code}
        name="costReference"
      />
    </PanelForm>
  );
};

export const CancelForm = ({ order, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const cancel = useMutation(orpc.maintenance.cancel.mutationOptions(useAfterChange(done)));

  return (
    <PanelForm
      save={(form) => cancel.mutate({ id: order.id, reason: text(form, 'reason') })}
      onCancel={done}
      pending={cancel.isPending}
      error={cancel.error}
      submit={t('Cancel order')}
    >
      <RowTextarea label={t('Reason')} icon={FIELD_ICONS.note} name="reason" required rows={3} />
    </PanelForm>
  );
};
