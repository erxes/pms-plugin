import { useMutation } from '@tanstack/react-query';
import { localTimeZone } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormInput, FormSelect, FormSheet, FormTextarea, SaveForm } from '../components/Forms.tsx';
import type { Inputs, Property } from '../lib/api.ts';
import { list, optional, optionalInt, optionalNumber, text } from '../lib/form.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

const TYPES = [
  'hotel',
  'resort',
  'camp',
  'apartment',
  'serviced_apartment',
  'guesthouse',
  'other',
] as const satisfies NonNullable<Inputs['property']['create']['type']>[];

const INHERIT = ['inherit', 'yes', 'no'] as const;

const tri = (form: FormData, name: string) => {
  const value = text(form, name);

  return value === 'inherit' || value === '' ? null : value === 'yes';
};

const triOf = (value: boolean | null | undefined) => {
  if (value === null || value === undefined) return 'inherit';

  return value ? 'yes' : 'no';
};

const fieldsOf = (form: FormData) => ({
  code: text(form, 'code'),
  name: text(form, 'name'),
  type: TYPES.find((type) => type === text(form, 'type')) ?? 'hotel',
  description: text(form, 'description'),
  address: text(form, 'address'),
  city: text(form, 'city'),
  country: text(form, 'country'),
  phone: text(form, 'phone'),
  email: text(form, 'email'),
  timezone: text(form, 'timezone'),
  currency: text(form, 'currency').toUpperCase(),
  amenities: list(form, 'amenities'),
  policies: text(form, 'policies'),
  holdMinutes: optionalInt(form, 'holdMinutes'),
  checkInTime: optional(form, 'checkInTime'),
  checkOutTime: optional(form, 'checkOutTime'),
  taxPercent: optionalNumber(form, 'taxPercent'),
  taxIncluded: tri(form, 'taxIncluded'),
  requireInspection: tri(form, 'requireInspection'),
});

const Details = ({ property }: { property?: Property }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <div className="grid grid-cols-2 gap-4">
        <FormInput label={t('Name')} name="name" required defaultValue={property?.name} />
        <FormInput label={t('Code')} name="code" required defaultValue={property?.code} />
        <FormSelect
          label={t('Type')}
          name="type"
          options={TYPES}
          defaultValue={property?.type ?? 'hotel'}
        />
        <FormInput
          label={t('Currency')}
          name="currency"
          required
          maxLength={3}
          defaultValue={property?.currency ?? 'MNT'}
        />
        <FormInput
          label={t('Time zone')}
          name="timezone"
          required
          defaultValue={property?.timezone ?? localTimeZone() ?? 'Asia/Ulaanbaatar'}
        />
        <FormInput label={t('Phone')} name="phone" type="tel" defaultValue={property?.phone} />
        <FormInput label={t('Email')} name="email" type="email" defaultValue={property?.email} />
        <FormInput label={t('City')} name="city" defaultValue={property?.city} />
        <FormInput label={t('Country')} name="country" defaultValue={property?.country} />
        <FormInput label={t('Address')} name="address" defaultValue={property?.address} />
      </div>
      <FormInput
        label={t('Amenities (comma separated)')}
        name="amenities"
        defaultValue={property?.amenities.join(', ')}
      />
      <FormTextarea
        label={t('Description')}
        name="description"
        rows={2}
        defaultValue={property?.description}
      />
      <FormTextarea
        label={t('Policies')}
        name="policies"
        rows={2}
        defaultValue={property?.policies}
      />
    </>
  );
};

const Rules = ({ property }: { property?: Property }) => {
  const { t } = useTranslation('pms');
  const inherit = { inherit: t('As in settings'), yes: t('Yes'), no: t('No') };

  return (
    <>
      <p className="text-xs text-muted-foreground">
        {t('rules-hint', 'Leave a rule empty to use the one in Settings.')}
      </p>
      <div className="grid grid-cols-2 gap-4">
        <FormInput
          label={t('Check-in time')}
          name="checkInTime"
          type="time"
          defaultValue={property?.checkInTime ?? ''}
        />
        <FormInput
          label={t('Check-out time')}
          name="checkOutTime"
          type="time"
          defaultValue={property?.checkOutTime ?? ''}
        />
        <FormInput
          label={t('Hold minutes')}
          name="holdMinutes"
          type="number"
          min={1}
          defaultValue={property?.holdMinutes ?? ''}
        />
        <FormInput
          label={t('Tax %')}
          name="taxPercent"
          type="number"
          min={0}
          max={100}
          step="0.01"
          defaultValue={property?.taxPercent ?? ''}
        />
        <FormSelect
          label={t('Prices include tax')}
          name="taxIncluded"
          options={INHERIT}
          names={inherit}
          defaultValue={triOf(property?.taxIncluded)}
        />
        <FormSelect
          label={t('Inspect after cleaning')}
          name="requireInspection"
          options={INHERIT}
          names={inherit}
          defaultValue={triOf(property?.requireInspection)}
        />
      </div>
    </>
  );
};

export const PropertySheet = ({
  property,
  open,
  onClose,
}: {
  property?: Property;
  open: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const after = useAfterChange(onClose);
  const create = useMutation(orpc.property.create.mutationOptions(after));
  const update = useMutation(orpc.property.update.mutationOptions(after));
  const { error, isPending } = property ? update : create;

  const save = (form: FormData) => {
    if (property) update.mutate({ id: property.id, ...fieldsOf(form) });
    else create.mutate(fieldsOf(form));
  };

  return (
    <FormSheet open={open} onClose={onClose} title={property?.name ?? t('New property')}>
      <SaveForm save={save} error={error} pending={isPending}>
        <Details property={property} />
        <Rules property={property} />
      </SaveForm>
    </FormSheet>
  );
};
