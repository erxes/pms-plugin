import { RecordPage } from 'erxes-ui';
import { type ComponentType, lazy } from 'react';
import { Navigate, useParams } from 'react-router-dom';
import { PROPERTY_SETTINGS } from '@/settings/sections.ts';
import type { Need } from '~/lib/access.tsx';
import { RECORDS } from '~/lib/records.ts';

export const page = <K extends string>(loader: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(async () => ({ default: (await loader())[name] }));

const recordPage = (contentType: string) => {
  const RecordRoute = () => (
    <RecordPage contentType={contentType} contentId={useParams().id ?? ''} />
  );

  return RecordRoute;
};

/** The pages under `/pms`, but for settings, which have a layout of their own. */
export const ROUTES: { path: string; action: Need; Component: ComponentType }[] = [
  {
    path: 'overview',
    action: 'pms.property.view',
    Component: page(() => import('@/overview/OverviewPage.tsx'), 'OverviewPage'),
  },
  {
    path: 'calendar',
    action: ['pms.reservation.view', 'pms.property.view'],
    Component: page(() => import('@/calendar/CalendarPage.tsx'), 'CalendarPage'),
  },
  {
    path: 'reservations',
    action: ['pms.reservation.view', 'pms.property.view'],
    Component: page(() => import('@/reservations/ReservationsPage.tsx'), 'ReservationsPage'),
  },
  {
    path: 'reservations/:id',
    action: ['pms.reservation.view', 'pms.property.view'],
    Component: recordPage(RECORDS.reservation.type),
  },
  {
    path: 'front-desk',
    action: ['pms.reservation.view', 'pms.property.view'],
    Component: page(() => import('@/frontdesk/FrontDeskPage.tsx'), 'FrontDeskPage'),
  },
  {
    path: 'properties',
    action: 'pms.property.view',
    // Properties are a settings page; the old address still opens it.
    Component: () => <Navigate to={PROPERTY_SETTINGS} replace />,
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
    path: 'services',
    action: 'pms.service.view',
    Component: page(() => import('@/services/menu/ServicesPage.tsx'), 'ServicesPage'),
  },
  {
    path: 'services/:id',
    action: 'pms.service.view',
    Component: recordPage(RECORDS.service.type),
  },
  {
    path: 'service-orders',
    action: 'pms.service.view',
    Component: page(() => import('@/services/orders/ServiceOrdersPage.tsx'), 'ServiceOrdersPage'),
  },
  {
    path: 'service-orders/:id',
    action: 'pms.service.view',
    Component: recordPage(RECORDS.serviceOrder.type),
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
];
