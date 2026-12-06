import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { RowDate } from '~/components/DateRows.tsx';
import { PanelForm, RowInput } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { text } from '~/lib/form.ts';
import { addDays } from '@pms/api/dates';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { RoomSelect } from '@/rooms/components/RoomSelect.tsx';
import { useLostRoom } from '@/rooms/hooks/useLostRoom.ts';
import { stayFromToday } from '@/rooms/utils/roomChoices.ts';
import { useHotelToday } from '~/lib/property.tsx';
import { roomOf } from '@/rooms/utils/roomOf.ts';
import type { FormProps } from '@/frontdesk/types/stayForm.ts';
import { stayIdOf } from '@/frontdesk/utils/stayForm.ts';

export { CheckInForm } from './CheckInForm.tsx';

export { CheckOutForm } from './CheckOutForm.tsx';

export const MoveForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');

  const move = useMutation(
    orpc.stay.move.mutationOptions({ ...useAfterSave(done), ...useLostRoom() }),
  );

  const today = useHotelToday(reservation.propertyId);

  const save = (form: FormData) =>
    move.mutate({
      id: stayIdOf(reservation),
      roomId: roomOf(form) ?? '',
      reason: text(form, 'reason'),
    });

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={move.isPending}
      error={move.error}
      submit={t('Move')}
    >
      <RoomSelect
        label={t('New room')}
        propertyId={reservation.propertyId}
        roomTypeId={reservation.roomTypeId}
        exclude={reservation.roomId ?? undefined}
        readyOnly
        stay={today ? stayFromToday(today, reservation.checkOut) : undefined}
        except={[reservation.id]}
      />
      <RowInput label={t('Reason')} icon={FIELD_ICONS.note} name="reason" />
    </PanelForm>
  );
};

export const ExtendForm = ({ reservation, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const extend = useMutation(orpc.stay.extend.mutationOptions(useAfterSave(done)));
  const earliest = addDays(reservation.checkOut, 1);

  return (
    <PanelForm
      save={(form) =>
        extend.mutate({ id: stayIdOf(reservation), checkOut: text(form, 'checkOut') })
      }
      onCancel={done}
      pending={extend.isPending}
      error={extend.error}
      submit={t('Extend')}
    >
      <RowDate
        label={t('Check-out')}
        icon={FIELD_ICONS.date}
        name="checkOut"
        required
        min={earliest}
        defaultValue={earliest}
      />
    </PanelForm>
  );
};
