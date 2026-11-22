import { IconBuilding } from '@tabler/icons-react';
import { AppLayout, NavigationMenuLinkItem, Sidebar } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { PropertyList } from '@/properties/components/PropertyList.tsx';
import { AddButton } from '~/components/ListPage.tsx';
import { Page } from '~/components/Page.tsx';
import { useAccess } from '~/lib/access.tsx';
import { propertyOverviewPath, useProperty } from '~/lib/property.tsx';
import { RECORDS } from '~/lib/records.ts';

export const PropertiesPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { properties } = useProperty();

  return (
    <AppLayout
      id="pms:properties"
      title={t('Property management')}
      sidebar={
        <Sidebar.Group>
          <Sidebar.GroupLabel>{t('Properties')}</Sidebar.GroupLabel>
          <Sidebar.GroupContent>
            <Sidebar.Menu>
              {properties.map(({ id, name }) => (
                <NavigationMenuLinkItem
                  key={id}
                  to={propertyOverviewPath(id)}
                  name={name}
                  icon={IconBuilding}
                />
              ))}
            </Sidebar.Menu>
          </Sidebar.GroupContent>
        </Sidebar.Group>
      }
    >
      <Page
        fixed
        icon={IconBuilding}
        crumbs={[{ label: t('Properties') }]}
        actions={
          can('pms.property.manage') && (
            <AddButton recordType={RECORDS.property.type}>{t('New property')}</AddButton>
          )
        }
      >
        <PropertyList />
      </Page>
    </AppLayout>
  );
};
