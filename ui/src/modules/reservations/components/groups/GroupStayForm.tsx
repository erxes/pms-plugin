import { useMutation } from '@tanstack/react-query';
import { Button, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { balanceDueOf } from '@/frontdesk/utils/stayForm.ts';
import { WaiveFee } from '@/reservations/components/Terms.tsx';
import { PanelForm, RowSwitch } from '~/components/Panel.tsx';
import { Money } from '~/components/Cells.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Inputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { RECORDS } from '~/lib/records.ts';
import { orpc } from '~/orpc.ts';

export const GroupStayForm = ({
  group,
  arriving,
  currency,
  done,
}: {
  group: Inputs['reservation']['getGroup'];
  arriving: boolean;
  currency: string;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { open } = useOpenRecord();
  const after = useAfterSave(done);
  const checkIn = useMutation(orpc.stay.checkInGroup.mutationOptions(after));
  const checkOut = useMutation(orpc.stay.checkOutGroup.mutationOptions(after));
  const due = balanceDueOf(checkOut.error);
  const label = arriving ? t('Check in group') : t('Check out group');

  const save = (form: FormData) => {
    if (arriving) checkIn.mutate({ ...group, idVerified: checked(form, 'idVerified') });
    else
      checkOut.mutate({
        ...group,
        leaveBalance: checked(form, 'leaveBalance'),
        waiveFee: checked(form, 'waiveFee'),
      });
  };

  return (
    <PanelForm
      save={save}
      onCancel={done}
      submit={label}
      pending={checkIn.isPending || checkOut.isPending}
      error={checkIn.error ?? checkOut.error}
    >
      {arriving ? (
        <RowSwitch label={t('Group IDs checked')} name="idVerified" icon={FIELD_ICONS.document} />
      ) : (
        <>
          <WaiveFee />
          {can('pms.folio.close') && (
            <RowSwitch label={t('Leave balance')} name="leaveBalance" icon={FIELD_ICONS.amount} />
          )}
          {due && can('pms.folio.view') && (
            <Button
              type="button"
              size="sm"
              variant="secondary"
              onClick={() => open({ contentType: RECORDS.folio.type, contentId: due.folioId })}
            >
              {t('Open the folio')} · <Money amount={due.balance} currency={currency} />
            </Button>
          )}
        </>
      )}
    </PanelForm>
  );
};
