import { useMutation } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { PanelForm } from '~/components/Panel.tsx';
import { text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { RoomDefaults } from '@/rooms/types/roomForm.ts';
import { roomLocationFields } from '@/rooms/utils/roomFields.ts';
import { roomNumbers } from '@/rooms/utils/roomNumbers.ts';
import { RoomFields, RoomPlace } from './RoomForm.tsx';
import { RoomNumbersField } from './RoomNumbersField.tsx';

export const RoomBulkForm = ({
  defaults,
  onClose,
}: {
  defaults: RoomDefaults;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');

  const create = useMutation(
    orpc.room.createMany.mutationOptions(
      useAfterSave(({ count }) => {
        toast({ title: t('bulk-rooms-added', 'Rooms added ({{count}})', { count }) });
        onClose();
      }),
    ),
  );

  return (
    <PanelForm
      save={(form) => {
        const { numbers } = roomNumbers(text(form, 'numbers'));

        if (!numbers?.length || create.isPending) return;

        create.mutate({
          ...roomLocationFields(form),
          propertyId: text(form, 'propertyId'),
          numbers,
        });
      }}
      onCancel={onClose}
      pending={create.isPending}
      error={create.error}
      submit={t('Create rooms', 'Create rooms')}
    >
      <RoomPlace defaults={defaults} />
      <RoomNumbersField required disabled={create.isPending} onChange={create.reset} />
      <RoomFields />
    </PanelForm>
  );
};
