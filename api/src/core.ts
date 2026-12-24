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

/** Issues the eBarimt receipt of payments recorded together (`modules/folios/services/paymentReceipts.ts`). */
export const PAYMENT_RECEIPT_JOB = 'payment_receipt';

export const ACCOUNTING_POST_JOB = 'accounting_post';
export const ACCOUNTING_BACKFILL_JOB = 'accounting_backfill';

/**
 * Builds, once on deploy, the PMS role of each member core made before roles moved, from what
 * their core role gave them (`modules/access/services/legacy.ts`).
 */
export const ROLES_IMPORT_JOB = 'roles_import';

/** Closes each property's day once its closing hour has passed (`modules/days`). */
export const DAY_CLOSE_JOB = 'day_close';

/** Sends a connection's changed availability, prices and restrictions to its channel manager. */
export const CHANNEL_PUSH_JOB = 'channel_push';

/** Turns one booking a channel manager sent into reservations, then confirms it there. */
export const CHANNEL_BOOKING_JOB = 'channel_booking';

/**
 * How often a channel push or booking is tried, the first wait and the longest, in seconds. Core
 * retries a job that throws with this backoff; on the last attempt PMS logs it dead instead.
 */
export const CHANNEL_PUSH_RETRY = { attempts: 10, delay: 30, maxDelay: 900 };

export const CHANNEL_BOOKING_RETRY = { attempts: 10, delay: 30, maxDelay: 3600 };

/** Every 10 minutes: pushes what a push missed, pulls missed bookings, flags a failing connection. */
export const CHANNEL_RECONCILE_JOB = 'channel_reconcile';

/** Hourly: sends MTO the tourists of the last 13 months when they changed (`modules/mto`). */
export const MTO_PUSH_JOB = 'mto_push';

/**
 * Queued with every change that moves goods: sends its core stock document as saved, until core
 * has it (`modules/stock/documents.ts`).
 */
export const STOCK_SYNC_JOB = 'stock_sync';

/**
 * On install and daily: refreshes what PMS copied of each product it sells, such as whether it is
 * goods, so a missed product event heals (`modules/sync/refresh.ts`).
 */
export const PRODUCTS_REFRESH_JOB = 'products_refresh';

/** The integration tile in core's Settings › Integrations that sends MTO the tourist counts. */
export const MTO_INTEGRATION = 'mto';

export const PERMISSIONS = {
  view: 'pms.property.view',
  propertyManage: 'pms.property.manage',
  propertyAll: 'pms.property.all',
  roomManage: 'pms.room.manage',
  roomStatus: 'pms.room.status',
  rateManage: 'pms.rate.manage',
  ratePublish: 'pms.rate.publish',
  reservationView: 'pms.reservation.view',
  reservationManage: 'pms.reservation.manage',
  reservationConfirm: 'pms.reservation.confirm',
  reservationCancel: 'pms.reservation.cancel',
  priceOverride: 'pms.reservation.price_override',
  reservationImport: 'pms.reservation.import',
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
  outletManage: 'pms.outlet.manage',
  hallManage: 'pms.hall.manage',
  checkView: 'pms.check.view',
  checkWork: 'pms.check.work',
  checkDiscount: 'pms.check.discount',
  checkPay: 'pms.check.pay',
  kitchenWork: 'pms.kitchen.work',
  tableBookingView: 'pms.table_booking.view',
  tableBookingManage: 'pms.table_booking.manage',
  folioView: 'pms.folio.view',
  folioCharge: 'pms.folio.charge',
  folioAdjust: 'pms.folio.adjust',
  approvalDecide: 'pms.approval.decide',
  folioClose: 'pms.folio.close',
  paymentManage: 'pms.payment.manage',
  reportView: 'pms.report.view',
  shiftWork: 'pms.shift.work',
  shiftManage: 'pms.shift.manage',
  dayClose: 'pms.day.close',
  dayReopen: 'pms.day.reopen',
  settingsManage: 'pms.settings.manage',
  auditView: 'pms.audit.view',
  channelView: 'pms.channel.view',
  channelManage: 'pms.channel.manage',
  mtoRegistration: 'pms.mto.registration',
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

/** Each record with a timeline, its label, and the permission to view the record. */
export const TIMELINES = [
  ['reservation', 'Reservation', P.reservationView],
  ['folio', 'Folio', P.folioView],
  ['room', 'Room', P.view],
  ['housekeeping_task', 'Housekeeping task', P.housekeepingView],
  ['maintenance_order', 'Maintenance order', P.maintenanceView],
  ['service_order', 'Service order', P.serviceView],
  ['rate_plan', 'Rate plan', P.view],
  ['property', 'Property', P.view],
  ['room_type', 'Room type', P.view],
  ['channel', 'Channel connection', P.channelView],
  ['cash_shift', 'Cash shift', P.shiftWork],
] as const;

export type TimelineType = (typeof TIMELINES)[number][0];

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
  // The staff app signs in with erxes (OAuth, PKCE); `server.ts` serves this page, which hands the
  // code on to the app (`modules/access/http/mobileCallback.ts`).
  oauth: { redirectUris: [`${config.publicUrl}/mobile/callback`] },
  scopes: [
    'customers:read',
    'customers:write',
    // Pricing rules for a segment ask core whether the guest is in it (`modules/pricing/guest.ts`).
    'views:read',
    'products:read',
    'products:write',
    // Goods sold at an outlet leave its stock in core (`modules/stock`).
    'inventories:write',
    // Room type photos on the hotel's website (`modules/website/http/images.ts`).
    'files:read',
    'payments:read',
    'payments:write',
    'notifications:write',
    'users:read',
    // The hotel's website, where guests sign in (`modules/website/services/corePortal.ts`).
    'portals:write',
    // The channel manager's API key (`modules/channels/services/accounts.ts`) and MTO's
    // connection code (`modules/mto/services/connect.ts`).
    'secrets:write',
    // Imported reservations keep their old history (`modules/reservations/procedures/history.ts`).
    'activities:write',
    // Cash in a foreign currency is converted at the day's rate (`modules/folios/services/foreign.ts`).
    'exchange_rates:read',
  ],
  subscriptions: [
    'core.payment.*',
    'core.customer.updated',
    'core.customer.merged',
    'core.customer.deleted',
    'core.product.updated',
    'core.product.archived',
  ],
  pluginReads: [
    {
      plugin: 'accounting',
      permissions: ['accounting.posting.send'],
      reason: 'Post folio sales, payments and refunds to the ledger',
    },
  ],
  jobs: [
    {
      name: ACCOUNTING_POST_JOB,
      cron: '* * * * *',
      retry: { attempts: 25, delay: 30, maxDelay: 21_600 },
    },
    {
      name: ROLES_IMPORT_JOB,
      // Daily too, for members and rules the deploy's run could not finish.
      cron: '50 18 * * *',
      onInstall: true,
      retry: { attempts: 10, delay: 30, maxDelay: 3600 },
    },
    {
      name: ACCOUNTING_BACKFILL_JOB,
      onInstall: true,
      retry: { attempts: 25, delay: 30, maxDelay: 21_600 },
    },
    // Retried for about a day while core can't be reached.
    { name: STOCK_SYNC_JOB, retry: { attempts: 25, delay: 30, maxDelay: 21_600 } },
    {
      name: PRODUCTS_REFRESH_JOB,
      cron: '35 18 * * *',
      onInstall: true,
      retry: { attempts: 10, delay: 60, maxDelay: 3600 },
    },
    { name: NOTIFY_JOB, retry: { attempts: 10, delay: 30, maxDelay: 3600 } },
    { name: REMIND_JOB, cron: '0 * * * *', retry: { attempts: 3, delay: 60, maxDelay: 600 } },
    { name: DAY_CLOSE_JOB, cron: '5 * * * *', retry: { attempts: 3, delay: 60, maxDelay: 600 } },
    { name: VOID_INVOICES_JOB, retry: { attempts: 10, delay: 30, maxDelay: 3600 } },
    { name: PAYMENT_RECEIPT_JOB, retry: { attempts: 10, delay: 30, maxDelay: 3600 } },
    { name: CHANNEL_PUSH_JOB, retry: CHANNEL_PUSH_RETRY },
    { name: CHANNEL_BOOKING_JOB, retry: CHANNEL_BOOKING_RETRY },
    {
      name: CHANNEL_RECONCILE_JOB,
      cron: '*/10 * * * *',
      retry: { attempts: 3, delay: 60, maxDelay: 300 },
    },
    { name: MTO_PUSH_JOB, cron: '23 * * * *', retry: { attempts: 3, delay: 60, maxDelay: 600 } },
  ],
  // One per channel manager adapter, keyed by it (`pms_channel_accounts.adapter`), and MTO.
  integrations: [
    {
      key: 'channex',
      name: 'Channex',
      summary: 'Sell rooms on Booking.com, Expedia, Trip.com and Airbnb through Channex',
      category: 'productivity',
      permission: P.channelManage,
    },
    {
      key: MTO_INTEGRATION,
      name: 'mto.pms',
      summary: 'Send MTO how many tourists you served each month, by country',
      category: 'productivity',
      countries: ['MN'],
      permission: P.settingsManage,
    },
  ],
  ...EVENT_MANIFEST,
  notificationKinds: NOTIFICATION_KINDS,
  // Reservations and stays in core's customer filter (`manifest/relations.ts`).
  relations: RELATIONS,
  timelines: TIMELINES.map(([type, label]) => ({
    type: `${PLUGIN}.${type}`,
    label,
    // Core asks `/timelines/access` whether a member may read the record. No `permission` here:
    // core would check it against the member's core role, and PMS gives its rights itself.
    recordAccess: true,
  })),
  permissions: [
    permission(P.view, 'View properties, rooms, rates and the calendar'),
    permission(P.propertyManage, 'Create, change, archive and delete properties and room types'),
    permission(P.propertyAll, 'Work in every property'),
    permission(P.roomManage, 'Create and change rooms'),
    permission(P.roomStatus, 'Change room status and block rooms'),
    permission(P.rateManage, 'Create and change rate plans and prices'),
    permission(P.ratePublish, 'Activate and deactivate rate plans'),
    permission(P.reservationView, 'View reservations'),
    permission(P.reservationManage, 'Create and change reservations, hold and assign rooms'),
    permission(P.reservationConfirm, 'Confirm reservations'),
    permission(P.reservationCancel, 'Cancel reservations and mark no-shows'),
    permission(
      P.reservationImport,
      'Import past and future reservations, stays and payments from an old system',
    ),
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
    permission(P.outletManage, 'Change restaurants, bars and their menus'),
    permission(P.hallManage, 'Draw halls and their tables'),
    permission(P.checkView, 'View restaurant checks and their reports'),
    permission(P.checkWork, 'Open checks, charge them to rooms and bill them'),
    permission(P.checkDiscount, 'Give discounts on restaurant checks'),
    permission(P.checkPay, 'Take payment for restaurant checks'),
    permission(P.kitchenWork, 'Mark the kitchen’s orders ready and served'),
    permission(P.tableBookingView, 'View table bookings'),
    permission(P.tableBookingManage, 'Book tables, move bookings and seat guests'),
    permission(P.folioView, 'View folios'),
    permission(P.folioCharge, 'Add charges to folios'),
    permission(P.folioAdjust, 'Adjust, void and move folio charges'),
    permission(
      P.approvalDecide,
      'Approve or reject refunds, voids and discounts above the property’s limit',
      'Approving one does it; a member approves their own request only when nobody else in the property may',
    ),
    permission(P.folioClose, 'Close and reopen folios'),
    permission(P.paymentManage, 'Ask for payments, record and refund them'),
    permission(P.reportView, 'View the overview and reports'),
    permission(P.shiftWork, 'Open, count and close their own cash drawer shift'),
    permission(P.shiftManage, 'Manage cash drawers and shift times, see and close every shift'),
    permission(P.dayClose, 'See the night audit and run it to close the day'),
    permission(P.dayReopen, 'Reopen the latest closed day, with a reason'),
    permission(P.settingsManage, 'Change property management settings'),
    permission(P.auditView, 'View the audit log of every change'),
    permission(P.channelView, 'View channel connections and the bookings OTAs send'),
    permission(P.channelManage, 'Connect, map and run channel connections'),
    // Its own group: settings and owner roles do not imply filling MTO's registration.
    {
      action: P.mtoRegistration,
      label: 'Fill the company’s MTO membership registration',
      group: 'MTO integration',
    },
  ],
  assistant: { skills: ASSISTANT_SKILLS },
} satisfies PluginManifest;
