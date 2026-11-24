import { IconSettings } from '@tabler/icons-react';
import { AppLayout, AppLayoutFooterLink, Spinner } from 'erxes-ui';
import { Suspense } from 'react';
import { settingsByGroup } from '@/settings/utils/sections.ts';
import { NAV } from './layout/nav.ts';
import { PmsSidebar } from './layout/PmsSidebar.tsx';
import { SettingsLayout } from './layout/SettingsLayout.tsx';
import { page, ROUTES } from './routes.tsx';
import { useTranslation } from 'react-i18next';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AccessGuard, type WayOut, useAccess } from '~/lib/access.tsx';
import { addPmsStyles } from '~/lib/pluginStyles.ts';
import { registerTranslations } from '~/i18n/i18n.ts';

addPmsStyles();

registerTranslations();

/** Pages the sidebar doesn't list, by the first word of their path, for the no-access notice. */
const OFF_NAV = [{ name: 'Properties', path: 'properties' }];

const Loading = () => (
  <div className="flex h-full items-center justify-center">
    <Spinner />
  </div>
);

const SETTINGS = { name: 'Settings', action: 'pms.settings.manage' } as const;

const SettingsPage = page(() => import('@/settings/SettingsPage.tsx'), 'SettingsPage');

const PropertiesPage = page(
  () => import('@/properties/pages/PropertiesPage.tsx'),
  'PropertiesPage',
);

const PropertyIndex = ({ wayOut }: { wayOut: WayOut | null }) => {
  const { t } = useTranslation('pms');
  const { can, loading, error } = useAccess();

  if (loading) return <Loading />;

  if (wayOut && !error && !can('pms.property.view')) return <Navigate to={wayOut.to} replace />;

  return (
    <AccessGuard action="pms.property.view" page={t('Properties')} wayOut={wayOut}>
      <Suspense fallback={<Loading />}>
        <PropertiesPage />
      </Suspense>
    </AccessGuard>
  );
};

/** Settings, each on its own page: `/pms/settings/<section>`. */
const SettingsPages = ({ home, wayOut }: { home: string; wayOut: WayOut | null }) => {
  const { t } = useTranslation('pms');
  const { search } = useLocation();
  const first = settingsByGroup().flatMap(({ sections }) => sections)[0];

  return (
    <SettingsLayout back={home}>
      <AccessGuard action={SETTINGS.action} page={t(SETTINGS.name)} wayOut={wayOut}>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route
              index
              element={
                <Navigate
                  to={{ pathname: first ? `/pms/settings/${first.id}` : home, search }}
                  replace
                />
              }
            />
            <Route path=":section" element={<SettingsPage />} />
            <Route path="*" element={<Navigate to="/pms/settings" replace />} />
          </Routes>
        </Suspense>
      </AccessGuard>
    </SettingsLayout>
  );
};

const Pages = ({ home, wayOut }: { home: string; wayOut: WayOut | null }) => {
  const { t } = useTranslation('pms');
  const { can, error, loading } = useAccess();

  const pageOf = (path: string) =>
    t([...NAV, ...OFF_NAV].find((item) => item.path === path.split('/')[0])?.name ?? '');

  return (
    <AppLayout
      id="pms"
      title={t('Property management')}
      sidebar={<PmsSidebar />}
      footer={
        !loading &&
        (error !== null || can(SETTINGS.action)) && (
          <AppLayoutFooterLink to="/pms/settings" name={t(SETTINGS.name)} icon={IconSettings} />
        )
      }
    >
      {loading ? (
        <Loading />
      ) : (
        <Suspense fallback={<Loading />}>
          <Routes>
            {ROUTES.map(({ path, action, Component }) => (
              <Route
                key={path}
                path={path}
                element={
                  <AccessGuard action={action} page={pageOf(path)} wayOut={wayOut}>
                    <Component />
                  </AccessGuard>
                }
              />
            ))}
            <Route path="*" element={<Navigate to={home} replace />} />
          </Routes>
        </Suspense>
      )}
    </AppLayout>
  );
};

export const Pms = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const first = NAV.find((item) => can(item.action));
  const home = `/pms/${first?.path ?? 'overview'}`;
  const wayOut = first ? { to: home, name: t(first.name) } : null;

  return (
    <Routes>
      <Route index element={<PropertyIndex wayOut={wayOut} />} />
      <Route path="properties" element={<Navigate to="/pms" replace />} />
      <Route path="settings/*" element={<SettingsPages home={home} wayOut={wayOut} />} />
      <Route path="*" element={<Pages home={home} wayOut={wayOut} />} />
    </Routes>
  );
};
