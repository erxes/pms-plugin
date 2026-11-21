import { useTranslation } from 'react-i18next';
import { AddButton } from '~/components/ListPage.tsx';
import { useAccess } from '~/lib/access.tsx';
import { RECORDS } from '~/lib/records.ts';
import { PropertyList } from '@/properties/components/PropertyList.tsx';

export const PropertySettingsActions = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();

  return can('pms.property.manage') ? (
    <AddButton recordType={RECORDS.property.type}>{t('New property')}</AddButton>
  ) : null;
};

export const PropertySettings = PropertyList;
