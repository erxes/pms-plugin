import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { PanelForm, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

export const CancelOrderForm = ({ orderId, done }: { orderId: string; done: () => void }) => {
  const { t } = useTranslation('pms');
  const cancel = useMutation(orpc.serviceOrder.cancel.mutationOptions(useAfterSave(done)));

  return (
    <PanelForm
      save={(form) => cancel.mutate({ id: orderId, reason: text(form, 'reason') })}
      onCancel={done}
      pending={cancel.isPending}
      error={cancel.error}
      submit={t('Cancel service order')}
    >
      <RowTextarea label={t('Reason')} icon={FIELD_ICONS.note} name="reason" required rows={3} />
    </PanelForm>
  );
};
