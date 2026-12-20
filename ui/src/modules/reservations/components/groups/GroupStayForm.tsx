import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { BalanceDueNotice } from '@/frontdesk/components/BalanceDueNotice.tsx';
import { LeaveBalance } from '@/frontdesk/components/CheckOutBill.tsx';
import { balanceDueOf } from '@/frontdesk/utils/stayForm.ts';
import { WaiveFee } from '@/reservations/components/Terms.tsx';
import { PanelForm, RowSwitch } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { useSettings } from '~/lib/settings.ts';
import { orpc } from '~/orpc.ts';
import { duesOf, GroupDues } from './GroupDues.tsx';

const GroupDeparture = ({
  propertyId,
  data,
  currency,
  failed,
}: {
  propertyId: string;
  data: Outputs['reservation']['getGroup'];
  currency: string;
  failed: boolean;
}) => {
  const { can } = useAccess();
  const settle = useSettings(propertyId).data?.settleAtCheckOut ?? true;
  const dues = duesOf(data);

  return (
    <>
      <WaiveFee />
      <BalanceDueNotice owed={dues.owed} currency={currency} settle={settle} group />
      <GroupDues dues={dues} currency={currency} />
      {settle && (dues.owed > 0 || failed) && can('pms.folio.close') && <LeaveBalance />}
    </>
  );
};

export const GroupStayForm = ({
  group,
  data,
  arriving,
  currency,
  done,
}: {
  group: Inputs['reservation']['getGroup'];
  data: Outputs['reservation']['getGroup'];
  arriving: boolean;
  currency: string;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  const after = useAfterSave(done);
  const client = useQueryClient();
  const checkIn = useMutation(orpc.stay.checkInGroup.mutationOptions(after));

  // A refusal for money due reloads the rooming list, so the amounts it shows are current.
  const checkOut = useMutation(
    orpc.stay.checkOutGroup.mutationOptions({
      ...after,
      onError: () => void client.invalidateQueries({ queryKey: orpc.reservation.getGroup.key() }),
    }),
  );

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
        <GroupDeparture
          propertyId={group.propertyId}
          data={data}
          currency={currency}
          failed={balanceDueOf(checkOut.error) !== null}
        />
      )}
    </PanelForm>
  );
};
