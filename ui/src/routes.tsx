import { RecordPage } from 'erxes-ui';
import { type ComponentType, lazy } from 'react';
import { useParams } from 'react-router-dom';
import {
  APPROVALS_ACCESS,
  MTO_ACCESS,
  MY_ROOMS_ACCESS,
  SHIFTS_ACCESS,
  type Need,
} from '~/lib/access.tsx';
import { RECORDS } from '~/lib/records.ts';

export const page = <K extends string>(loader: () => Promise<Record<K, ComponentType>>, name: K) =>
  lazy(async () => ({ default: (await loader())[name] }));

const recordPage = (contentType: string) => {
  const RecordRoute = () => (
    <RecordPage contentType={contentType} contentId={useParams().id ?? ''} />
  );

  return RecordRoute;
};

/** Settings pages that are lists of records set up once, each in core's record panel. */
export const SETTINGS_PAGES: Record<string, ComponentType> = {
  'room-types': page(() => import('@/properties/pages/RoomTypesPage.tsx'), 'RoomTypesPage'),
  rooms: page(() => import('@/rooms/pages/RoomsPage.tsx'), 'RoomsPage'),
  rates: page(() => import('@/rates/pages/RatesPage.tsx'), 'RatesPage'),
  tags: page(() => import('@/reservations/pages/TagsPage.tsx'), 'TagsPage'),
  pricing: page(() => import('@/pricing/PricingPage.tsx'), 'PricingPage'),
  services: page(() => import('@/services/pages/ServicesPage.tsx'), 'ServicesPage'),
  outlets: page(() => import('@/restaurant/pages/OutletsPage.tsx'), 'OutletsPage'),
  'floor-plans': page(() => import('@/restaurant/pages/FloorPlansPage.tsx'), 'FloorPlansPage'),
  menu: page(() => import('@/restaurant/pages/MenuPage.tsx'), 'MenuPage'),
  'menu-categories': page(
    () => import('@/restaurant/pages/MenuCategoriesPage.tsx'),
    'MenuCategoriesPage',
  ),
  staff: page(() => import('@/settings/pages/StaffPage.tsx'), 'StaffPage'),
  roles: page(() => import('@/settings/pages/RolesPage.tsx'), 'RolesPage'),
  'audit-log': page(() => import('@/audit/pages/AuditPage.tsx'), 'AuditPage'),
  accounting: page(
    () => import('@/settings/components/AccountingRefused.tsx'),
    'AccountingRefused',
  ),
};

/** The pages under `/pms`, but for settings, which have a layout of their own. */
export const ROUTES: { path: string; action: Need; Component: ComponentType }[] = [
  {
    path: 'overview',
    action: ['pms.reservation.view', 'pms.property.view'],
    Component: page(() => import('@/overview/pages/OverviewPage.tsx'), 'OverviewPage'),
  },
  {
    path: 'calendar',
    action: ['pms.reservation.view', 'pms.property.view'],
    Component: page(() => import('@/calendar/pages/CalendarPage.tsx'), 'CalendarPage'),
  },
  {
    path: 'reservations',
    action: ['pms.reservation.view', 'pms.property.view'],
    Component: page(() => import('@/reservations/pages/ReservationsPage.tsx'), 'ReservationsPage'),
  },
  {
    path: 'reservations/:id',
    action: ['pms.reservation.view', 'pms.property.view'],
    Component: recordPage(RECORDS.reservation.type),
  },
  {
    path: 'front-desk',
    action: ['pms.reservation.view', 'pms.property.view'],
    Component: page(() => import('@/frontdesk/pages/FrontDeskPage.tsx'), 'FrontDeskPage'),
  },
  {
    path: 'approvals',
    action: APPROVALS_ACCESS,
    Component: page(() => import('@/approvals/pages/ApprovalsPage.tsx'), 'ApprovalsPage'),
  },
  {
    path: 'approvals/:id',
    action: APPROVALS_ACCESS,
    Component: recordPage(RECORDS.approval.type),
  },
  {
    path: 'shifts',
    action: SHIFTS_ACCESS,
    Component: page(() => import('@/shifts/pages/ShiftsPage.tsx'), 'ShiftsPage'),
  },
  {
    path: 'night-audit',
    action: 'pms.day.close',
    Component: page(() => import('@/days/pages/NightAuditPage.tsx'), 'NightAuditPage'),
  },
  {
    path: 'shifts/:id',
    action: SHIFTS_ACCESS,
    Component: recordPage(RECORDS.shift.type),
  },
  {
    path: 'properties/:id',
    action: 'pms.property.view',
    Component: recordPage(RECORDS.property.type),
  },
  {
    path: 'room-types/:id',
    action: 'pms.property.view',
    Component: recordPage(RECORDS.roomType.type),
  },
  {
    path: 'rooms/:id',
    action: 'pms.property.view',
    Component: recordPage(RECORDS.room.type),
  },
  {
    path: 'guests',
    action: 'pms.guest.view',
    Component: page(() => import('@/guests/pages/GuestsPage.tsx'), 'GuestsPage'),
  },
  {
    path: 'housekeeping',
    action: 'pms.housekeeping.view',
    Component: page(() => import('@/housekeeping/pages/HousekeepingPage.tsx'), 'HousekeepingPage'),
  },
  {
    path: 'my-rooms',
    action: MY_ROOMS_ACCESS,
    Component: page(() => import('@/housekeeping/pages/MyRoomsPage.tsx'), 'MyRoomsPage'),
  },
  {
    path: 'housekeeping/:id',
    action: 'pms.housekeeping.view',
    Component: recordPage(RECORDS.housekeepingTask.type),
  },
  {
    path: 'maintenance',
    action: 'pms.maintenance.view',
    Component: page(() => import('@/maintenance/pages/MaintenancePage.tsx'), 'MaintenancePage'),
  },
  {
    path: 'maintenance/:id',
    action: 'pms.maintenance.view',
    Component: recordPage(RECORDS.maintenanceOrder.type),
  },
  {
    path: 'services/:id',
    action: 'pms.service.view',
    Component: recordPage(RECORDS.service.type),
  },
  {
    path: 'service-orders',
    action: 'pms.service.view',
    Component: page(() => import('@/services/pages/ServiceOrdersPage.tsx'), 'ServiceOrdersPage'),
  },
  {
    path: 'service-orders/:id',
    action: 'pms.service.view',
    Component: recordPage(RECORDS.serviceOrder.type),
  },
  {
    path: 'restaurant',
    action: ['pms.check.view', 'pms.report.view'],
    Component: page(
      () => import('@/restaurant/pages/RestaurantOverviewPage.tsx'),
      'RestaurantOverviewPage',
    ),
  },
  {
    path: 'pos',
    action: 'pms.check.work',
    Component: page(() => import('@/restaurant/pages/PosPage.tsx'), 'PosPage'),
  },
  {
    path: 'kitchen',
    action: 'pms.kitchen.work',
    Component: page(() => import('@/restaurant/pages/KitchenPage.tsx'), 'KitchenPage'),
  },
  {
    path: 'menu/:id',
    action: 'pms.check.view',
    Component: recordPage(RECORDS.menuItem.type),
  },
  {
    path: 'checks',
    action: 'pms.check.view',
    Component: page(() => import('@/restaurant/pages/ChecksPage.tsx'), 'ChecksPage'),
  },
  {
    path: 'checks/:id',
    action: 'pms.check.view',
    Component: recordPage(RECORDS.check.type),
  },
  {
    path: 'table-bookings',
    action: 'pms.table_booking.view',
    Component: page(() => import('@/restaurant/pages/TableBookingsPage.tsx'), 'TableBookingsPage'),
  },
  {
    path: 'table-bookings/:id',
    action: 'pms.table_booking.view',
    Component: recordPage(RECORDS.tableBooking.type),
  },
  {
    path: 'menu-categories/:id',
    action: 'pms.property.view',
    Component: recordPage(RECORDS.menuCategory.type),
  },
  {
    path: 'floor-plans/:id',
    action: 'pms.property.view',
    Component: recordPage(RECORDS.hall.type),
  },
  {
    path: 'site-plan',
    action: ['pms.reservation.view', 'pms.property.view'],
    Component: page(() => import('@/sitePlan/pages/SitePlanPage.tsx'), 'SitePlanPage'),
  },
  {
    path: 'site-plans/:id',
    action: 'pms.room.manage',
    Component: page(() => import('@/sitePlan/pages/SiteEditorPage.tsx'), 'SiteEditorPage'),
  },
  {
    path: 'halls/:id',
    action: 'pms.property.view',
    Component: page(() => import('@/restaurant/pages/HallEditorPage.tsx'), 'HallEditorPage'),
  },
  {
    path: 'staff/:id',
    action: 'pms.property.manage',
    Component: recordPage(RECORDS.staff.type),
  },
  {
    path: 'roles/:id',
    action: 'pms.property.manage',
    Component: recordPage(RECORDS.role.type),
  },
  {
    path: 'outlets/:id',
    action: 'pms.check.view',
    Component: recordPage(RECORDS.outlet.type),
  },
  {
    path: 'folios',
    action: 'pms.folio.view',
    Component: page(() => import('@/folios/pages/FoliosPage.tsx'), 'FoliosPage'),
  },
  {
    path: 'folios/:id',
    action: 'pms.folio.view',
    Component: recordPage(RECORDS.folio.type),
  },
  {
    path: 'pricing/:id',
    action: 'pms.rate.manage',
    Component: recordPage(RECORDS.pricingRule.type),
  },
  {
    path: 'rates/:id',
    action: 'pms.property.view',
    Component: recordPage(RECORDS.ratePlan.type),
  },
  {
    path: 'rate-restrictions/:id',
    action: 'pms.property.view',
    Component: recordPage(RECORDS.rateRestriction.type),
  },
  {
    path: 'channels',
    action: 'pms.channel.view',
    Component: page(() => import('@/channels/pages/ChannelsPage.tsx'), 'ChannelsPage'),
  },
  {
    path: 'channels/:id',
    action: 'pms.channel.view',
    Component: recordPage(RECORDS.channel.type),
  },
  {
    path: 'channel-bookings/:id',
    action: 'pms.channel.view',
    Component: recordPage(RECORDS.channelBooking.type),
  },
  {
    path: 'reports',
    action: 'pms.report.view',
    Component: page(() => import('@/reports/pages/ReportsPage.tsx'), 'ReportsPage'),
  },
  {
    path: 'mto/registration',
    action: MTO_ACCESS,
    Component: page(() => import('@/mto/pages/MtoRegistrationPage.tsx'), 'MtoRegistrationPage'),
  },
  {
    path: 'mto/jobs',
    action: MTO_ACCESS,
    Component: page(() => import('@/mto/pages/MtoJobsPage.tsx'), 'MtoJobsPage'),
  },
  {
    path: 'mto/jobs/:id',
    action: MTO_ACCESS,
    Component: recordPage(RECORDS.mtoJob.type),
  },
];
