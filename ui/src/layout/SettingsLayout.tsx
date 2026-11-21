import { IconChevronLeft } from '@tabler/icons-react';
import { AppLayout, NavigationMenuLinkItem, Sidebar } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { sectionsFor } from '@/settings/utils/sections.ts';
import { useAccess } from '~/lib/access.tsx';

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
              <Sidebar.MenuItem>
                <Sidebar.MenuButton render={<Link to={back} />}>
                  <IconChevronLeft />
                  <span>{t('Back to PMS')}</span>
                </Sidebar.MenuButton>
              </Sidebar.MenuItem>
              {sectionsFor(can).map(({ id, name, icon }) => (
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
