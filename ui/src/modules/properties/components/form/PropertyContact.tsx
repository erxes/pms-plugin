import { PanelSection } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowInput } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { Contact } from '@/properties/types/form.ts';

export const PropertyContact = ({ property }: { property: Contact }) => {
  const { t } = useTranslation('pms');

  return (
    <PanelSection title={t('Contact')} nested>
      <RowInput
        label={t('Phone')}
        icon={FIELD_ICONS.phone}
        name="phone"
        type="tel"
        defaultValue={property.phone}
      />
      <RowInput
        label={t('Email')}
        icon={FIELD_ICONS.email}
        name="email"
        type="email"
        defaultValue={property.email}
      />
      <RowInput
        label={t('City')}
        icon={FIELD_ICONS.address}
        name="city"
        defaultValue={property.city}
      />
      <RowInput
        label={t('Region')}
        icon={FIELD_ICONS.address}
        hint={t('region-hint', 'Province or state')}
        name="region"
        defaultValue={property.region}
      />
      <RowInput
        label={t('Postal code')}
        icon={FIELD_ICONS.postalCode}
        name="postalCode"
        defaultValue={property.postalCode}
      />
      <RowInput
        label={t('Country')}
        icon={FIELD_ICONS.country}
        name="country"
        defaultValue={property.country}
      />
      <RowInput
        label={t('Address')}
        icon={FIELD_ICONS.address}
        name="address"
        defaultValue={property.address}
      />
    </PanelSection>
  );
};
