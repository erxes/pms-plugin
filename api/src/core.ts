import type { PluginManifest } from '@erxes/core-contract';
import { createCoreClient } from '@erxes/plugin-sdk';
import { config, PLUGIN } from '#/config.ts';

export const core = createCoreClient({
  coreUrl: config.coreUrl,
  plugin: PLUGIN,
  clientSecret: config.pluginSecret,
});

export const PERMISSIONS = {
  view: 'pms.property.view',
  propertyManage: 'pms.property.manage',
  roomManage: 'pms.room.manage',
  roomStatus: 'pms.room.status',
  rateManage: 'pms.rate.manage',
  ratePublish: 'pms.rate.publish',
  reservationView: 'pms.reservation.view',
  reservationManage: 'pms.reservation.manage',
  reservationConfirm: 'pms.reservation.confirm',
  reservationCancel: 'pms.reservation.cancel',
  priceOverride: 'pms.reservation.price_override',
  stayManage: 'pms.stay.manage',
  guestView: 'pms.guest.view',
  guestManage: 'pms.guest.manage',
  guestPersonal: 'pms.guest.personal',
  housekeepingView: 'pms.housekeeping.view',
  housekeepingManage: 'pms.housekeeping.manage',
  housekeepingWork: 'pms.housekeeping.work',
  housekeepingInspect: 'pms.housekeeping.inspect',
  maintenanceView: 'pms.maintenance.view',
  maintenanceManage: 'pms.maintenance.manage',
  maintenanceWork: 'pms.maintenance.work',
  maintenanceClose: 'pms.maintenance.close',
  folioView: 'pms.folio.view',
  folioCharge: 'pms.folio.charge',
  folioAdjust: 'pms.folio.adjust',
  folioClose: 'pms.folio.close',
  paymentManage: 'pms.payment.manage',
  reportView: 'pms.report.view',
  settingsManage: 'pms.settings.manage',
} as const;

export type Permission = (typeof PERMISSIONS)[keyof typeof PERMISSIONS];

const P = PERMISSIONS;
const GROUP = 'Property management';

const permission = (action: Permission, label: string, description?: string) => ({
  action,
  label,
  description,
  group: GROUP,
});

const EVENTS = [
  ['pms.reservation.created', 'Reservation created'],
  ['pms.reservation.updated', 'Reservation updated'],
  ['pms.reservation.confirmed', 'Reservation confirmed'],
  ['pms.reservation.cancelled', 'Reservation cancelled'],
  ['pms.reservation.no_show', 'Guest did not arrive'],
  ['pms.inventory_hold.created', 'Room held'],
  ['pms.inventory_hold.confirmed', 'Held room became a reservation'],
  ['pms.inventory_hold.released', 'Held room released'],
  ['pms.stay.checked_in', 'Guest checked in'],
  ['pms.stay.checked_out', 'Guest checked out'],
  ['pms.stay.room_moved', 'Guest moved to another room'],
  ['pms.room.status_changed', 'Room status changed'],
  ['pms.housekeeping.task_created', 'Housekeeping task created'],
  ['pms.housekeeping.task_completed', 'Housekeeping task completed'],
  ['pms.maintenance.order_completed', 'Maintenance order completed'],
  ['pms.folio.balance_changed', 'Folio balance changed'],
] as const;

export type EventType = (typeof EVENTS)[number][0];

const CUSTOMER_EVENTS = ['pms.reservation.', 'pms.stay.'];

const FRONT_DESK: Permission[] = [
  P.view,
  P.reservationView,
  P.reservationManage,
  P.reservationConfirm,
  P.reservationCancel,
  P.stayManage,
  P.guestView,
  P.guestManage,
  P.housekeepingView,
  P.maintenanceView,
  P.folioView,
  P.folioCharge,
  P.paymentManage,
];

export const manifest = {
  title: 'Property management',
  description:
    'Properties, rooms, rates, reservations, stays, housekeeping, maintenance and folios',
  version: config.version,
  ui: { remote: 'pms_ui', entry: config.uiEntryUrl },
  api: { url: `${config.publicUrl}/api` },
  scopes: [
    'customers:read',
    'customers:write',
    'products:read',
    'products:write',
    'payments:read',
    'payments:write',
  ],
  subscriptions: [
    'core.payment.*',
    'core.customer.updated',
    'core.customer.merged',
    'core.product.updated',
  ],
  events: EVENTS.map(([type, label]) => ({
    type,
    label,
    subject: CUSTOMER_EVENTS.some((prefix) => type.startsWith(prefix))
      ? ('customer' as const)
      : undefined,
  })),
  activityTypes: [
    {
      type: 'pms.reservation.created',
      label: 'Reserved a room',
      icon: 'IconCalendarEvent',
      color: '#2563eb',
    },
    {
      type: 'pms.reservation.confirmed',
      label: 'Reservation confirmed',
      icon: 'IconCalendarEvent',
      color: '#16a34a',
    },
    {
      type: 'pms.reservation.cancelled',
      label: 'Reservation cancelled',
      icon: 'IconCalendarEvent',
      color: '#dc2626',
    },
    {
      type: 'pms.reservation.no_show',
      label: 'Did not arrive',
      icon: 'IconCalendarEvent',
      color: '#dc2626',
    },
    { type: 'pms.stay.checked_in', label: 'Checked in', icon: 'IconUserCheck', color: '#16a34a' },
    { type: 'pms.stay.checked_out', label: 'Checked out', icon: 'IconUserCheck', color: '#64748b' },
  ],
  permissions: [
    permission(P.view, 'View properties, rooms, rates and the calendar'),
    permission(P.propertyManage, 'Create, change and archive properties and room types'),
    permission(P.roomManage, 'Create and change rooms'),
    permission(P.roomStatus, 'Change room status and block rooms'),
    permission(P.rateManage, 'Create and change rate plans and prices'),
    permission(P.ratePublish, 'Activate and deactivate rate plans'),
    permission(P.reservationView, 'View reservations'),
    permission(P.reservationManage, 'Create and change reservations, hold and assign rooms'),
    permission(P.reservationConfirm, 'Confirm reservations'),
    permission(P.reservationCancel, 'Cancel reservations and mark no-shows'),
    permission(P.priceOverride, 'Give discounts and waive fees'),
    permission(P.stayManage, 'Check guests in and out, move rooms and extend stays'),
    permission(P.guestView, 'View guests'),
    permission(P.guestManage, 'Create and change guests'),
    permission(
      P.guestPersonal,
      'See guest documents and birth dates',
      'Document type and number, and the date of birth',
    ),
    permission(P.housekeepingView, 'View housekeeping tasks'),
    permission(P.housekeepingManage, 'Create and assign housekeeping tasks'),
    permission(P.housekeepingWork, 'Start and complete housekeeping tasks'),
    permission(P.housekeepingInspect, 'Inspect cleaned rooms'),
    permission(P.maintenanceView, 'View maintenance orders'),
    permission(P.maintenanceManage, 'Create, assign and schedule maintenance orders'),
    permission(P.maintenanceWork, 'Start and complete maintenance orders'),
    permission(P.maintenanceClose, 'Verify and close maintenance orders'),
    permission(P.folioView, 'View folios'),
    permission(P.folioCharge, 'Add charges to folios'),
    permission(P.folioAdjust, 'Adjust, void and move folio charges'),
    permission(P.folioClose, 'Close and reopen folios'),
    permission(P.paymentManage, 'Ask for payments, record and refund them'),
    permission(P.reportView, 'View the overview and reports'),
    permission(P.settingsManage, 'Change property management settings'),
  ],
  permissionSets: [
    {
      key: 'front_desk',
      label: 'Front desk',
      description: 'Reservations, check-in, check-out and guest folios',
      permissions: FRONT_DESK,
    },
    {
      key: 'housekeeper',
      label: 'Housekeeper',
      description: 'Sees rooms and does cleaning tasks',
      permissions: [P.view, P.housekeepingView, P.housekeepingWork],
    },
    {
      key: 'housekeeping_supervisor',
      label: 'Housekeeping supervisor',
      description: 'Assigns cleaning, inspects rooms and reports faults',
      permissions: [
        P.view,
        P.roomStatus,
        P.housekeepingView,
        P.housekeepingManage,
        P.housekeepingWork,
        P.housekeepingInspect,
        P.maintenanceView,
        P.maintenanceManage,
      ],
    },
    {
      key: 'technician',
      label: 'Maintenance technician',
      description: 'Sees and completes maintenance orders',
      permissions: [P.view, P.maintenanceView, P.maintenanceWork],
    },
    {
      key: 'revenue_manager',
      label: 'Revenue manager',
      description: 'Rates, reports and price overrides',
      permissions: [
        P.view,
        P.rateManage,
        P.ratePublish,
        P.reservationView,
        P.priceOverride,
        P.folioView,
        P.reportView,
      ],
    },
  ],
} satisfies PluginManifest;
