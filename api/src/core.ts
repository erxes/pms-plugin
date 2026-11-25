import type { PluginManifest } from '@erxes/core-contract';
import { createCoreClient } from '@erxes/plugin-sdk';
import { ASSISTANT_SKILLS } from '#/assistant.ts';
import { EVENT_MANIFEST } from '#/manifest/activity.ts';
import { config, PLUGIN } from '#/config.ts';
import { NOTIFICATION_KINDS } from '#/modules/notifications/rules/notices.ts';
import { RELATIONS } from '#/manifest/relations.ts';
import { TRANSLATIONS } from '#/manifest/translations.ts';

export const core = createCoreClient({
  coreUrl: config.coreUrl,
  plugin: PLUGIN,
  clientSecret: config.pluginSecret,
});

export const NOTIFY_JOB = 'notify';

export const REMIND_JOB = 'remind';

export const VOID_INVOICES_JOB = 'void_invoices';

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
  serviceView: 'pms.service.view',
  serviceManage: 'pms.service.manage',
  serviceWork: 'pms.service.work',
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

const TIMELINES = [
  ['reservation', 'Reservation', P.reservationView],
  ['folio', 'Folio', P.folioView],
  ['room', 'Room', P.view],
  ['housekeeping_task', 'Housekeeping task', P.housekeepingView],
  ['maintenance_order', 'Maintenance order', P.maintenanceView],
  ['service_order', 'Service order', P.serviceView],
  ['rate_plan', 'Rate plan', P.view],
  ['property', 'Property', P.view],
  ['room_type', 'Room type', P.view],
] as const;

const FRONT_DESK: Permission[] = [
  P.view,
  P.reservationView,
  P.reservationManage,
  P.reservationConfirm,
  P.reservationCancel,
  P.stayManage,
  P.guestView,
  P.guestManage,
  P.guestPersonal,
  P.housekeepingView,
  P.maintenanceView,
  P.serviceView,
  P.serviceWork,
  P.folioView,
  P.folioCharge,
  P.paymentManage,
];

export const manifest = {
  title: 'PMS',
  translations: TRANSLATIONS,
  description:
    'Properties, rooms, rates, reservations, stays, housekeeping, maintenance and folios',
  version: config.version,
  ui: { remote: 'pms_ui', entry: config.uiEntryUrl },
  // `server.ts` serves the procedures as REST at /api/v1, the portal API at /portal/v1 (its
  // /me routes for the signed-in guest), and their documents here.
  api: {
    url: `${config.publicUrl}/api`,
    docs: [
      { audience: 'member', path: '/openapi/member.json' },
      { audience: 'portal', path: '/openapi/portal.json' },
    ],
  },
  scopes: [
    'customers:read',
    'customers:write',
    'products:read',
    'products:write',
    // Room type photos on the hotel's website (`modules/website/http/images.ts`).
    'files:read',
    'payments:read',
    'payments:write',
    'notifications:write',
    'users:read',
    // The hotel's website, where guests sign in (`modules/website/services/corePortal.ts`).
    'portals:write',
  ],
  subscriptions: [
    'core.payment.*',
    'core.customer.updated',
    'core.customer.merged',
    'core.customer.deleted',
    'core.product.updated',
    'core.product.archived',
  ],
  jobs: [
    { name: NOTIFY_JOB, retry: { attempts: 10, delay: 30, maxDelay: 3600 } },
    { name: REMIND_JOB, cron: '0 * * * *', retry: { attempts: 3, delay: 60, maxDelay: 600 } },
    { name: VOID_INVOICES_JOB, retry: { attempts: 10, delay: 30, maxDelay: 3600 } },
  ],
  ...EVENT_MANIFEST,
  notificationKinds: NOTIFICATION_KINDS,
  // Reservations and stays in core's customer filter (`manifest/relations.ts`).
  relations: RELATIONS,
  timelines: TIMELINES.map(([type, label, view]) => ({
    type: `${PLUGIN}.${type}`,
    label,
    permission: view,
  })),
  permissions: [
    permission(P.view, 'View properties, rooms, rates and the calendar'),
    permission(P.propertyManage, 'Create, change, archive and delete properties and room types'),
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
    permission(P.guestPersonal, 'See guest documents', 'Document type and number'),
    permission(P.housekeepingView, 'View housekeeping tasks'),
    permission(P.housekeepingManage, 'Create and assign housekeeping tasks'),
    permission(P.housekeepingWork, 'Start and complete housekeeping tasks'),
    permission(P.housekeepingInspect, 'Inspect cleaned rooms'),
    permission(P.maintenanceView, 'View maintenance orders'),
    permission(P.maintenanceManage, 'Create, assign and schedule maintenance orders'),
    permission(P.maintenanceWork, 'Start and complete maintenance orders'),
    permission(P.maintenanceClose, 'Verify and close maintenance orders'),
    permission(P.serviceView, 'View the service menu and service orders'),
    permission(P.serviceManage, 'Change the service menu'),
    permission(P.serviceWork, 'Take, accept, complete and cancel service orders'),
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
      key: 'service_staff',
      label: 'Service staff',
      description: 'Sees and completes the services guests order',
      permissions: [P.view, P.serviceView, P.serviceWork],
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
        P.reservationManage,
        P.priceOverride,
        P.folioView,
        P.reportView,
      ],
    },
  ],
  assistant: { skills: ASSISTANT_SKILLS },
} satisfies PluginManifest;
