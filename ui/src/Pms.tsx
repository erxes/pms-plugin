import { IconSettings } from '@tabler/icons-react';
import { AppLayout, AppLayoutFooterLink, Spinner } from 'erxes-ui';
import { Suspense } from 'react';
import { SETTINGS_SECTIONS, sectionOf, sectionsFor } from '@/settings/utils/sections.ts';
import { NAV } from './layout/nav.ts';
import { PmsSidebar } from './layout/PmsSidebar.tsx';
import { SettingsLayout } from './layout/SettingsLayout.tsx';
import { page, ROUTES, SETTINGS_PAGES } from './routes.tsx';
import { useTranslation } from 'react-i18next';
import { Navigate, Route, Routes, useLocation, useParams } from 'react-router-dom';
import { AccessGuard, NoRights, type WayOut, useAccess } from '~/lib/access.tsx';
import { addPmsStyles } from '~/lib/pluginStyles.ts';
import { registerTranslations } from '~/i18n/i18n.ts';
import { useMtoFirstVisit } from '@/mto/hooks/useMtoFirstVisit.ts';

addPmsStyles();

registerTranslations();

/** Pages the sidebar doesn't list, by the first word of their path, for the no-access notice. */
const OFF_NAV = [
  { name: 'Properties', path: 'properties' },
  ...SETTINGS_SECTIONS.map(({ id, name }) => ({ name, path: id })),
];

const Loading = () => (
  <div className="flex h-full items-center justify-center">
    <Spinner />
  </div>
);

const SETTINGS = 'Settings';

const SettingsPage = page(() => import('@/settings/SettingsPage.tsx'), 'SettingsPage');

const PropertiesPage = page(
  () => import('@/properties/pages/PropertiesPage.tsx'),
  'PropertiesPage',
);

const PropertyIndex = ({ wayOut }: { wayOut: WayOut | null }) => {
  const { t } = useTranslation('pms');
  const { can, loading, error } = useAccess();
  const toMto = useMtoFirstVisit();

  if (loading || toMto) return <Loading />;

  if (wayOut && !error && !can('pms.property.view')) return <Navigate to={wayOut.to} replace />;

  return (
    <AccessGuard action="pms.property.view" page={t('Properties')} wayOut={wayOut}>
      <Suspense fallback={<Loading />}>
        <PropertiesPage />
      </Suspense>
    </AccessGuard>
  );
};

/** One settings page, for a member whose role includes its permission. */
const SettingsSection = ({ wayOut }: { wayOut: WayOut | null }) => {
  const { t } = useTranslation('pms');
  const { allProperties } = useAccess();
  const section = sectionOf(useParams().section);
  // Who works where is for members who work in every property; others never see the page.
  const shown = sectionsFor(() => true, allProperties).some(({ id }) => id === section?.id);

  if (!section || !shown) return <Navigate to="/pms/settings" replace />;

  const Records = SETTINGS_PAGES[section.id];

  return (
    <AccessGuard action={section.action} page={t(section.name)} wayOut={wayOut}>
      {Records ? <Records /> : <SettingsPage />}
    </AccessGuard>
  );
};

/** Settings, each on its own page: `/pms/settings/<section>`, the first the member may open. */
const SettingsPages = ({ home, wayOut }: { home: string; wayOut: WayOut | null }) => {
  const { search } = useLocation();
  const { can, loading, allProperties } = useAccess();
  const first = sectionsFor(can, allProperties)[0];

  return (
    <SettingsLayout back={home}>
      {loading ? (
        <Loading />
      ) : (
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
            <Route path=":section" element={<SettingsSection wayOut={wayOut} />} />
            <Route path="*" element={<Navigate to="/pms/settings" replace />} />
          </Routes>
        </Suspense>
      )}
    </SettingsLayout>
  );
};

const Pages = ({ home, wayOut }: { home: string; wayOut: WayOut | null }) => {
  const { t } = useTranslation('pms');
  const { can, error, loading, allProperties } = useAccess();

  const pageOf = (path: string) =>
    t(
      [...NAV, ...OFF_NAV].find((item) => path === item.path || path.startsWith(`${item.path}/`))
        ?.name ?? '',
    );

  return (
    <AppLayout
      id="pms"
      title={t('Property management')}
      sidebar={<PmsSidebar />}
      footer={
        !loading &&
        (error !== null || sectionsFor(can, allProperties).length > 0) && (
          <AppLayoutFooterLink to="/pms/settings" name={t(SETTINGS)} icon={IconSettings} />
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

/** The point of sale: home for a member who works checks but not the front desk, such as a cashier. */
const POS_PATH = 'pos';

export const Pms = () => {
  const { t } = useTranslation('pms');
  const { can, noRights } = useAccess();
  const posOnly = can('pms.check.work') && !can('pms.property.view');

  const first =
    (posOnly ? NAV.find((item) => item.path === POS_PATH) : undefined) ??
    NAV.find((item) => can(item.action));

  const home = `/pms/${first?.path ?? 'overview'}`;
  const wayOut = first ? { to: home, name: t(first.name) } : null;

  if (noRights) return <NoRights />;

  return (
    <Routes>
      <Route index element={<PropertyIndex wayOut={wayOut} />} />
      <Route path="properties" element={<Navigate to="/pms" replace />} />
      <Route path="settings/*" element={<SettingsPages home={home} wayOut={wayOut} />} />
      <Route path="*" element={<Pages home={home} wayOut={wayOut} />} />
    </Routes>
  );
};
