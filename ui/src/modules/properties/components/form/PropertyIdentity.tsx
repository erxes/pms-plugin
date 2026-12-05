import { localTimeZone } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowsNameCode } from '~/components/NameCode.tsx';
import { RowInput, RowSelect } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { Identity, PropertyDraft } from '@/properties/types/form.ts';
import { PROPERTY_TYPES } from '@/properties/utils/propertyValues.ts';

export const PropertyIdentity = ({
  property,
  initial,
  onNameChange,
}: {
  property?: Identity;
  initial?: Partial<PropertyDraft>;
  onNameChange?: (name: string) => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <RowsNameCode
        name={property?.name ?? initial?.name}
        code={property?.code}
        onNameChange={onNameChange}
      />
      <RowSelect
        label={t('Type')}
        icon={FIELD_ICONS.type}
        name="type"
        options={PROPERTY_TYPES}
        defaultValue={property?.type ?? initial?.type ?? 'hotel'}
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
