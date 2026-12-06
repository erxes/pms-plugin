import { IconChevronLeft } from '@tabler/icons-react';
import { AppLayout, NavigationMenuLinkItem, Sidebar } from 'erxes-ui';
import { NavLabel } from './NavLabel.tsx';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { settingsByGroup } from '@/settings/utils/sections.ts';
import { useAccess } from '~/lib/access.tsx';
import { PropertySwitcher } from './PropertySwitcher.tsx';

const SETTINGS_HOME = '/pms/settings';

/** Settings have the sidebar to themselves: a way back, then each group’s pages. */
export const SettingsLayout = ({ back, children }: { back: string; children: ReactNode }) => {
  const { t } = useTranslation('pms');
  const { can, allProperties } = useAccess();

  return (
    <AppLayout
      id="pms:settings"
      title={t('PMS settings')}
      sidebar={
        <>
          {/* As core's own Settings: the way back pinned on top, then each group's pages. */}
          <Sidebar.Header variant="sticky">
            <Sidebar.Menu>
              <Sidebar.MenuItem>
                <Sidebar.MenuButton render={<Link to={back} />}>
                  <IconChevronLeft />
                  <span>{t('Back to PMS')}</span>
                </Sidebar.MenuButton>
              </Sidebar.MenuItem>
            </Sidebar.Menu>
          </Sidebar.Header>
          <Sidebar.Group variant="compact">
            <Sidebar.Menu>{can('pms.property.view') && <PropertySwitcher />}</Sidebar.Menu>
          </Sidebar.Group>
          {settingsByGroup(can, allProperties).map(({ group, sections }) => (
            <Sidebar.Group key={group} variant="compact">
              <Sidebar.GroupLabel>{t(group)}</Sidebar.GroupLabel>
              <Sidebar.GroupContent>
                <Sidebar.Menu>
                  {sections.map((section) => (
                    <NavigationMenuLinkItem
                      key={section.id}
                      to={`${SETTINGS_HOME}/${section.id}`}
                      icon={section.icon}
                      name={t(section.name)}
                      label={<NavLabel>{t(section.name)}</NavLabel>}
                    />
                  ))}
                </Sidebar.Menu>
              </Sidebar.GroupContent>
            </Sidebar.Group>
          ))}
        </>
      }
    >
      {children}
    </AppLayout>
  );
};
