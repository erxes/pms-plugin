import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FormInput, FormSelect, FormSheet, FormTextarea, SaveForm } from '../components/Forms.tsx';
import type { RoomType } from '../lib/api.ts';
import { int, list, text } from '../lib/form.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

const STATUSES = ['active', 'inactive'] as const satisfies RoomType['status'][];

const fieldsOf = (form: FormData) => ({
  code: text(form, 'code'),
  name: text(form, 'name'),
  description: text(form, 'description'),
  baseOccupancy: int(form, 'baseOccupancy'),
  maxAdults: int(form, 'maxAdults'),
  maxChildren: int(form, 'maxChildren'),
  maxOccupancy: int(form, 'maxOccupancy'),
  bedConfiguration: text(form, 'bedConfiguration'),
  amenities: list(form, 'amenities'),
  status: STATUSES.find((status) => status === text(form, 'status')) ?? 'active',
});

const Occupancy = ({ roomType }: { roomType?: RoomType }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="grid grid-cols-2 gap-4">
      <FormInput
        label={t('Base occupancy')}
        name="baseOccupancy"
        type="number"
        min={1}
        max={50}
        required
        defaultValue={roomType?.baseOccupancy ?? 2}
      />
      <FormInput
        label={t('Max occupancy')}
        name="maxOccupancy"
        type="number"
        min={1}
        max={50}
        required
        defaultValue={roomType?.maxOccupancy ?? 2}
      />
      <FormInput
        label={t('Max adults')}
        name="maxAdults"
        type="number"
        min={1}
        max={50}
        required
        defaultValue={roomType?.maxAdults ?? 2}
      />
      <FormInput
        label={t('Max children')}
        name="maxChildren"
        type="number"
        min={0}
        max={50}
        required
        defaultValue={roomType?.maxChildren ?? 0}
      />
    </div>
  );
};

const Details = ({ roomType }: { roomType?: RoomType }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <FormInput label={t('Name')} name="name" required defaultValue={roomType?.name} />
        <FormInput label={t('Code')} name="code" required defaultValue={roomType?.code} />
        <FormInput
          label={t('Beds')}
          name="bedConfiguration"
          defaultValue={roomType?.bedConfiguration}
        />
        <FormSelect
          label={t('Status')}
          name="status"
          options={STATUSES}
          defaultValue={roomType?.status ?? 'active'}
        />
      </div>
      <Occupancy roomType={roomType} />
      <FormInput
        label={t('Amenities (comma separated)')}
        name="amenities"
        defaultValue={roomType?.amenities.join(', ')}
      />
      <FormTextarea
        label={t('Description')}
        name="description"
        rows={2}
        defaultValue={roomType?.description}
      />
    </>
  );
};

export const RoomTypeSheet = ({
  propertyId,
  roomType,
  open,
  onClose,
}: {
  propertyId: string;
  roomType?: RoomType;
  open: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const after = useAfterChange(onClose);
  const create = useMutation(orpc.roomType.create.mutationOptions(after));
  const update = useMutation(orpc.roomType.update.mutationOptions(after));
  const { error, isPending } = roomType ? update : create;

  const save = (form: FormData) => {
    if (roomType) update.mutate({ id: roomType.id, ...fieldsOf(form) });
    else create.mutate({ propertyId, ...fieldsOf(form) });
  };

  return (
    <FormSheet open={open} onClose={onClose} title={roomType?.name ?? t('New room type')}>
      <SaveForm save={save} error={error} pending={isPending}>
        <Details roomType={roomType} />
      </SaveForm>
    </FormSheet>
  );
};
