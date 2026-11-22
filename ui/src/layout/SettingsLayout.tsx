import { IconChevronLeft } from '@tabler/icons-react';
import { AppLayout, NavigationMenuLinkItem, Sidebar } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { SETTINGS_SECTIONS } from '@/settings/utils/sections.ts';
import { useAccess } from '~/lib/access.tsx';
import { PropertySwitcher } from './PropertySwitcher.tsx';

/** Settings have the sidebar to themselves: a way back, then one link per page. */
export const SettingsLayout = ({ back, children }: { back: string; children: ReactNode }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();

  return (
    <AppLayout
      id="pms:settings"
      title={t('PMS settings')}
      sidebar={
        <Sidebar.Group>
          <Sidebar.GroupContent>
            <Sidebar.Menu>
              {can(['pms.settings.manage', 'pms.property.view']) && <PropertySwitcher />}
              <Sidebar.MenuItem className="mb-2">
                <Sidebar.MenuButton render={<Link to={back} />}>
                  <IconChevronLeft />
                  <span>{t('Back to PMS')}</span>
                </Sidebar.MenuButton>
              </Sidebar.MenuItem>
              {SETTINGS_SECTIONS.map(({ id, name, icon }) => (
                <NavigationMenuLinkItem
                  key={id}
                  to={`/pms/settings/${id}`}
                  icon={icon}
                  name={t(name)}
                />
              ))}
            </Sidebar.Menu>
          </Sidebar.GroupContent>
        </Sidebar.Group>
      }
    >
      {children}
    </AppLayout>
  );
};
