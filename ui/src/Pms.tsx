import {
  IconBed,
  IconBedFlat,
  IconBuilding,
  IconCalendar,
  IconCalendarEvent,
  IconChartBar,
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
  RecordPage,
  Sidebar,
  Skeleton,
  Spinner,
} from 'erxes-ui';
import { type ComponentType, lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import { type Action, AccessGuard, useAccess } from '~/lib/access.tsx';
import { addPmsStyles } from '~/lib/pluginStyles.ts';
import { registerTranslations } from '~/i18n/i18n.ts';
import { RECORDS } from '~/lib/records.ts';

addPmsStyles();

registerTranslations();

const page = <K extends string>(loader: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(async () => ({ default: (await loader())[name] }));

const recordPage = (contentType: string) => {
  const RecordRoute = () => (
    <RecordPage contentType={contentType} contentId={useParams().id ?? ''} />
  );

  return RecordRoute;
};

const NAV = [
  { name: 'Overview', path: 'overview', icon: IconLayoutDashboard, action: 'pms.property.view' },
  { name: 'Calendar', path: 'calendar', icon: IconCalendar, action: 'pms.reservation.view' },
  {
    name: 'Reservations',
    path: 'reservations',
    icon: IconCalendarEvent,
    action: 'pms.reservation.view',
  },
  { name: 'Front desk', path: 'front-desk', icon: IconDoor, action: 'pms.reservation.view' },
  { name: 'Properties', path: 'properties', icon: IconBuilding, action: 'pms.property.view' },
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
  { name: 'Folios', path: 'folios', icon: IconReceipt, action: 'pms.folio.view' },
  { name: 'Rates', path: 'rates', icon: IconTag, action: 'pms.property.view' },
  { name: 'Reports', path: 'reports', icon: IconChartBar, action: 'pms.report.view' },
] as const satisfies { name: string; path: string; icon: ComponentType; action: Action }[];

const SETTINGS = { name: 'Settings', path: 'settings', action: 'pms.settings.manage' } as const;

const ROUTES: { path: string; action: Action; Component: ComponentType }[] = [
  {
    path: 'overview',
    action: 'pms.property.view',
    Component: page(() => import('@/overview/OverviewPage.tsx'), 'OverviewPage'),
  },
  {
    path: 'calendar',
    action: 'pms.reservation.view',
    Component: page(() => import('@/calendar/CalendarPage.tsx'), 'CalendarPage'),
  },
  {
    path: 'reservations',
    action: 'pms.reservation.view',
    Component: page(() => import('@/reservations/ReservationsPage.tsx'), 'ReservationsPage'),
  },
  {
    path: 'reservations/:id',
    action: 'pms.reservation.view',
    Component: recordPage(RECORDS.reservation.type),
  },
  {
    path: 'front-desk',
    action: 'pms.reservation.view',
    Component: page(() => import('@/frontdesk/FrontDeskPage.tsx'), 'FrontDeskPage'),
  },
  {
    path: 'properties',
    action: 'pms.property.view',
    Component: page(() => import('@/properties/PropertiesPage.tsx'), 'PropertiesPage'),
  },
  {
    path: 'properties/:id',
    action: 'pms.property.view',
    Component: recordPage(RECORDS.property.type),
  },
  {
    path: 'room-types',
    action: 'pms.property.view',
    Component: page(() => import('@/properties/RoomTypesPage.tsx'), 'RoomTypesPage'),
  },
  {
    path: 'room-types/:id',
    action: 'pms.property.view',
    Component: recordPage(RECORDS.roomType.type),
  },
  {
    path: 'rooms',
    action: 'pms.property.view',
    Component: page(() => import('@/rooms/RoomsPage.tsx'), 'RoomsPage'),
  },
  {
    path: 'rooms/:id',
    action: 'pms.property.view',
    Component: recordPage(RECORDS.room.type),
  },
  {
    path: 'guests',
    action: 'pms.guest.view',
    Component: page(() => import('@/guests/GuestsPage.tsx'), 'GuestsPage'),
  },
  {
    path: 'housekeeping',
    action: 'pms.housekeeping.view',
    Component: page(() => import('@/housekeeping/HousekeepingPage.tsx'), 'HousekeepingPage'),
  },
  {
    path: 'housekeeping/:id',
    action: 'pms.housekeeping.view',
    Component: recordPage(RECORDS.housekeepingTask.type),
  },
  {
    path: 'maintenance',
    action: 'pms.maintenance.view',
    Component: page(() => import('@/maintenance/MaintenancePage.tsx'), 'MaintenancePage'),
  },
  {
    path: 'maintenance/:id',
    action: 'pms.maintenance.view',
    Component: recordPage(RECORDS.maintenanceOrder.type),
  },
  {
    path: 'folios',
    action: 'pms.folio.view',
    Component: page(() => import('@/folios/FoliosPage.tsx'), 'FoliosPage'),
  },
  {
    path: 'folios/:id',
    action: 'pms.folio.view',
    Component: recordPage(RECORDS.folio.type),
  },
  {
    path: 'rates',
    action: 'pms.property.view',
    Component: page(() => import('@/rates/RatesPage.tsx'), 'RatesPage'),
  },
  {
    path: 'rates/:id',
    action: 'pms.property.view',
    Component: recordPage(RECORDS.ratePlan.type),
  },
  {
    path: 'reports',
    action: 'pms.report.view',
    Component: page(() => import('@/reports/ReportsPage.tsx'), 'ReportsPage'),
  },
  {
    path: SETTINGS.path,
    action: SETTINGS.action,
    Component: page(() => import('@/settings/SettingsPage.tsx'), 'SettingsPage'),
  },
];

const Loading = () => (
  <div className="flex h-full items-center justify-center">
    <Spinner />
  </div>
);

const PmsSidebar = () => {
  const { t } = useTranslation('pms');
  const { can, error, loading } = useAccess();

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
          {NAV.filter((item) => error !== null || can(item.action)).map(({ path, name, icon }) => (
            <NavigationMenuLinkItem key={path} to={`/pms/${path}`} icon={icon} name={t(name)} />
          ))}
        </Sidebar.Menu>
      </Sidebar.GroupContent>
    </Sidebar.Group>
  );
};

export const Pms = () => {
  const { t } = useTranslation('pms');
  const { can, error, loading } = useAccess();
  const first = NAV.find((item) => can(item.action));
  const home = first?.path ?? 'overview';
  const wayOut = first ? { to: `/pms/${first.path}`, name: t(first.name) } : null;

  const pageOf = (path: string) =>
    t(NAV.find((item) => item.path === path.split('/')[0])?.name ?? SETTINGS.name);

  return (
    <AppLayout
      id="pms"
      title={t('Property management')}
      sidebar={<PmsSidebar />}
      footer={
        !loading &&
        (error !== null || can(SETTINGS.action)) && (
          <AppLayoutFooterLink
            to={`/pms/${SETTINGS.path}`}
            name={t(SETTINGS.name)}
            icon={IconSettings}
          />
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
            <Route path="*" element={<Navigate to={`/pms/${home}`} replace />} />
          </Routes>
        </Suspense>
      )}
    </AppLayout>
  );
};
