import {
  IconBed,
  IconBedFlat,
  IconBellRinging,
  IconCalendar,
  IconCalendarEvent,
  IconChartBar,
  IconChecklist,
  IconDoor,
  IconLayoutDashboard,
  IconReceipt,
  IconSettings,
  IconSparkles,
  IconTag,
  IconTool,
  IconUsers,
} from '@tabler/icons-react';
import {
  AppLayout,
  AppLayoutFooterLink,
  NavigationMenuLinkItem,
  Sidebar,
  Skeleton,
  Spinner,
} from 'erxes-ui';
import { type ComponentType, Suspense } from 'react';
import { PropertySwitcher } from './layout/PropertySwitcher.tsx';
import { SettingsLayout } from './layout/SettingsLayout.tsx';
import { page, ROUTES } from './routes.tsx';
import { useTranslation } from 'react-i18next';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import { AccessGuard, type Need, type WayOut, useAccess } from '~/lib/access.tsx';
import { addPmsStyles } from '~/lib/pluginStyles.ts';
import { PROPERTY_QUERY, propertySearch } from '~/lib/property.tsx';
import { registerTranslations } from '~/i18n/i18n.ts';

addPmsStyles();

registerTranslations();

const NAV = [
  { name: 'Overview', path: 'overview', icon: IconLayoutDashboard, action: 'pms.property.view' },
  {
    name: 'Calendar',
    path: 'calendar',
    icon: IconCalendar,
    action: ['pms.reservation.view', 'pms.property.view'],
  },
  {
    name: 'Reservations',
    path: 'reservations',
    icon: IconCalendarEvent,
    action: ['pms.reservation.view', 'pms.property.view'],
  },
  {
    name: 'Front desk',
    path: 'front-desk',
    icon: IconDoor,
    action: ['pms.reservation.view', 'pms.property.view'],
  },
  { name: 'Room types', path: 'room-types', icon: IconBedFlat, action: 'pms.property.view' },
  { name: 'Rooms', path: 'rooms', icon: IconBed, action: 'pms.property.view' },
  { name: 'Guests', path: 'guests', icon: IconUsers, action: 'pms.guest.view' },
  {
    name: 'Housekeeping',
    path: 'housekeeping',
    icon: IconSparkles,
    action: 'pms.housekeeping.view',
  },
  { name: 'Maintenance', path: 'maintenance', icon: IconTool, action: 'pms.maintenance.view' },
  { name: 'Services', path: 'services', icon: IconBellRinging, action: 'pms.service.view' },
  {
    name: 'Service orders',
    path: 'service-orders',
    icon: IconChecklist,
    action: 'pms.service.view',
  },
  { name: 'Folios', path: 'folios', icon: IconReceipt, action: 'pms.folio.view' },
  { name: 'Rates', path: 'rates', icon: IconTag, action: 'pms.property.view' },
  { name: 'Reports', path: 'reports', icon: IconChartBar, action: 'pms.report.view' },
] as const satisfies { name: string; path: string; icon: ComponentType; action: Need }[];

/** Pages the sidebar doesn't list, by the first word of their path, for the no-access notice. */
const OFF_NAV = [{ name: 'Properties', path: 'properties' }];

const Loading = () => (
  <div className="flex h-full items-center justify-center">
    <Spinner />
  </div>
);

const PmsSidebar = () => {
  const { t } = useTranslation('pms');
  const { can, error, loading } = useAccess();
  const location = useLocation();

  const search = propertySearch(
    new URLSearchParams(location.search).get(PROPERTY_QUERY) ?? undefined,
  );

  if (loading) {
    return (
      <div className="flex flex-col gap-2 p-3">
        {NAV.slice(0, 6).map(({ path }) => (
          <Skeleton key={path} className="h-5 w-32" />
        ))}
      </div>
    );
  }

  return (
    <Sidebar.Group>
      <Sidebar.GroupContent>
        <Sidebar.Menu>
          {can('pms.property.view') && <PropertySwitcher />}
          {NAV.filter((item) => error !== null || can(item.action)).map(({ path, name, icon }) => {
            const base = `/pms/${path}`;

            return (
              <NavigationMenuLinkItem
                key={path}
                to={`${base}${search}`}
                isActive={location.pathname === base || location.pathname.startsWith(`${base}/`)}
                icon={icon}
                name={t(name)}
              />
            );
          })}
        </Sidebar.Menu>
      </Sidebar.GroupContent>
    </Sidebar.Group>
  );
};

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

  return (
    <SettingsLayout back={home}>
      <AccessGuard action={SETTINGS.action} page={t(SETTINGS.name)} wayOut={wayOut}>
        <Suspense fallback={<Loading />}>
          <Routes>
            <Route path=":section?" element={<SettingsPage />} />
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
