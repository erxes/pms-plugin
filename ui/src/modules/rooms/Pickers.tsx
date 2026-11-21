import { useTranslation } from 'react-i18next';
import { RowSelect } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useProperty } from '~/lib/property.tsx';

export const PropertyRow = ({
  value,
  onChange,
}: {
  value?: string;
  onChange?: (id: string) => void;
}) => {
  const { t } = useTranslation('pms');
  const { properties, multiple, loading } = useProperty();
  const [only] = multiple ? [] : properties;

  if (only) return <input type="hidden" name="propertyId" value={only.id} />;

  return (
    <RowSelect
      key={value}
      label={t('Property')}
      icon={FIELD_ICONS.property}
      name="propertyId"
      required
      options={properties.map((property) => property.id)}
      names={Object.fromEntries(properties.map((property) => [property.id, property.name]))}
      defaultValue={value}
      loading={loading}
      onChange={onChange}
    />
  );
};
