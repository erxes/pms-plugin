import { useMutation } from '@tanstack/react-query';
import { localTimeZone, PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowTime, timeOf } from '~/components/DateRows.tsx';
import { RowsNameCode } from '~/components/NameCode.tsx';
import { PanelForm, RowInput, RowSelect, RowTextarea } from '~/components/Panel.tsx';
import type { Inputs, Property } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { list, optionalInt, optionalNumber, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

const PROPERTY_TYPES = [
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

const identityOf = (form: FormData) => ({
  code: text(form, 'code'),
  name: text(form, 'name'),
  type: PROPERTY_TYPES.find((type) => type === text(form, 'type')) ?? 'hotel',
  timezone: text(form, 'timezone'),
  currency: text(form, 'currency').toUpperCase(),
});

const contactOf = (form: FormData) => ({
  address: text(form, 'address'),
  city: text(form, 'city'),
  country: text(form, 'country'),
  phone: text(form, 'phone'),
  email: text(form, 'email'),
});

const aboutOf = (form: FormData) => ({
  description: form.has('description') ? text(form, 'description') : undefined,
  amenities: list(form, 'amenities'),
  policies: text(form, 'policies'),
});

const rulesOf = (form: FormData) => ({
  holdMinutes: optionalInt(form, 'holdMinutes'),
  checkInTime: timeOf(form, 'checkInTime'),
  checkOutTime: timeOf(form, 'checkOutTime'),
  taxPercent: optionalNumber(form, 'taxPercent'),
  taxIncluded: tri(form, 'taxIncluded'),
  requireInspection: tri(form, 'requireInspection'),
});

const Identity = ({ property }: { property?: Property }) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <RowsNameCode name={property?.name} code={property?.code} />
      <RowSelect
        label={t('Type')}
        icon={FIELD_ICONS.type}
        name="type"
        options={PROPERTY_TYPES}
        defaultValue={property?.type ?? 'hotel'}
      />
      <RowInput
        label={t('Currency')}
        icon={FIELD_ICONS.currency}
        name="currency"
        required
        maxLength={3}
        defaultValue={property?.currency ?? 'MNT'}
      />
      <RowInput
        label={t('Time zone')}
        icon={FIELD_ICONS.time}
        name="timezone"
        required
        defaultValue={property?.timezone ?? localTimeZone() ?? 'Asia/Ulaanbaatar'}
      />
    </>
  );
};

const Contact = ({ property }: { property?: Property }) => {
  const { t } = useTranslation('pms');

  return (
    <PanelSection title={t('Contact')} nested>
      <RowInput
        label={t('Phone')}
        icon={FIELD_ICONS.phone}
        name="phone"
        type="tel"
        defaultValue={property?.phone}
      />
      <RowInput
        label={t('Email')}
        icon={FIELD_ICONS.email}
        name="email"
        type="email"
        defaultValue={property?.email}
      />
      <RowInput
        label={t('City')}
        icon={FIELD_ICONS.address}
        name="city"
        defaultValue={property?.city}
      />
      <RowInput
        label={t('Country')}
        icon={FIELD_ICONS.country}
        name="country"
        defaultValue={property?.country}
      />
      <RowInput
        label={t('Address')}
        icon={FIELD_ICONS.address}
        name="address"
        defaultValue={property?.address}
      />
    </PanelSection>
  );
};

const Rules = ({ property }: { property?: Property }) => {
  const { t } = useTranslation('pms');
  const settings = t('As in settings');
  const inherit = { inherit: settings, yes: t('Yes'), no: t('No') };

  return (
    <PanelSection title={t('Rules')} nested>
      <p className="text-xs text-muted-foreground">
        {t('rules-hint', 'Empty fields follow Settings.')}
      </p>
      <RowTime
        label={t('Check-in')}
        unsetLabel={settings}
        icon={FIELD_ICONS.time}
        name="checkInTime"
        defaultValue={property?.checkInTime ?? ''}
      />
      <RowTime
        label={t('Check-out')}
        unsetLabel={settings}
        icon={FIELD_ICONS.time}
        name="checkOutTime"
        defaultValue={property?.checkOutTime ?? ''}
      />
      <RowInput
        label={t('Hold for')}
        unit={t('min')}
        hint={t('hold-hint', 'How long an unconfirmed booking keeps its room')}
        icon={FIELD_ICONS.time}
        name="holdMinutes"
        type="number"
        min={1}
        defaultValue={property?.holdMinutes ?? ''}
      />
      <RowInput
        label={t('Tax')}
        unit="%"
        icon={FIELD_ICONS.percent}
        name="taxPercent"
        type="number"
        min={0}
        max={100}
        step="0.01"
        defaultValue={property?.taxPercent ?? ''}
      />
      <RowSelect
        label={t('Tax included')}
        icon={FIELD_ICONS.percent}
        name="taxIncluded"
        options={INHERIT}
        names={inherit}
        defaultValue={triOf(property?.taxIncluded)}
      />
      <RowSelect
        label={t('Inspection')}
        hint={t('inspection-hint', 'A supervisor checks each cleaned room')}
        icon={FIELD_ICONS.amenities}
        name="requireInspection"
        options={INHERIT}
        names={inherit}
        defaultValue={triOf(property?.requireInspection)}
      />
    </PanelSection>
  );
};

const About = ({
  property,
  hideDescription,
}: {
  property?: Property;
  hideDescription?: boolean;
}) => {
  const { t } = useTranslation('pms');

  return (
    <PanelSection title={t('About')} nested>
      <RowInput
        label={t('Amenities')}
        icon={FIELD_ICONS.amenities}
        name="amenities"
        hint={t('comma-separated', 'Separate with commas')}
        defaultValue={property?.amenities.join(', ')}
      />
      {!hideDescription && (
        <RowTextarea
          label={t('Description')}
          icon={FIELD_ICONS.description}
          name="description"
          rows={2}
          defaultValue={property?.description}
        />
      )}
      <RowTextarea
        label={t('Policies')}
        icon={FIELD_ICONS.note}
        name="policies"
        rows={2}
        defaultValue={property?.policies}
      />
    </PanelSection>
  );
};

export const PropertyForm = ({
  property,
  readOnly,
  onSaved,
  onCancel,
  hideDescription,
}: {
  property?: Property;
  readOnly?: boolean;
  onSaved?: (property: Property) => void;
  onCancel?: () => void;
  hideDescription?: boolean;
}) => {
  const { t } = useTranslation('pms');
  const after = useAfterChange(onSaved);
  const create = useMutation(orpc.property.create.mutationOptions(after));
  const update = useMutation(orpc.property.update.mutationOptions(after));
  const { error, isPending } = property ? update : create;

  const save = (form: FormData) => {
    if (!property) {
      create.mutate(identityOf(form));

      return;
    }

    update.mutate({
      id: property.id,
      ...identityOf(form),
      ...contactOf(form),
      ...rulesOf(form),
      ...aboutOf(form),
    });
  };

  return (
    <PanelForm
      save={save}
      onCancel={onCancel}
      pending={isPending}
      error={error}
      readOnly={readOnly}
      submit={property ? undefined : t('Create property')}
      next={
        property
          ? undefined
          : t(
              'property-next',
              'Next: contact details and rules on the property, then its room types and rooms.',
            )
      }
    >
      <Identity property={property} />
      {property && <Contact property={property} />}
      {property && <Rules property={property} />}
      {property && <About property={property} hideDescription={hideDescription} />}
    </PanelForm>
  );
};
