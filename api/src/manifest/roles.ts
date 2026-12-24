import { type Permission, PERMISSIONS as P } from '#/core.ts';

/** A role every organisation starts with (`pms_roles.preset_key`). */
export interface Preset {
  key: string;
  name: string;
  description: string;
  permissions: Permission[];
}

/**
 * What the desk does: reservations, stays, folios, payments, its cash shift and the night audit
 * with its reports, and the rooms it sells: their status, blocks and the repairs that free them.
 */
const frontDesk: Permission[] = [
  P.view,
  P.roomStatus,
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
  P.maintenanceClose,
  P.serviceView,
  P.serviceWork,
  P.tableBookingView,
  P.folioView,
  P.folioCharge,
  P.paymentManage,
  P.shiftWork,
  P.dayClose,
  P.reportView,
];

/** The books: folios, payments, cash shifts, approvals, reports and the audit log. */
const accountant: Permission[] = [
  P.view,
  P.reservationView,
  P.guestView,
  P.folioView,
  P.folioAdjust,
  P.folioClose,
  P.paymentManage,
  P.checkView,
  P.approvalDecide,
  P.shiftWork,
  P.shiftManage,
  P.reportView,
  P.auditView,
];

/**
 * The roles PMS seeds in every organisation, in its staff's words. A member is given one of
 * these, or a copy the hotel changed. `pms.property.all` is never in a role: a member works in
 * every property when their staff row names none.
 */
export const PRESETS: Preset[] = [
  {
    key: 'front_desk',
    name: 'Ресепшн',
    description: 'Захиалга, байрлуулах, гаргах, зочны данс',
    permissions: frontDesk,
  },
  {
    key: 'housekeeper',
    name: 'Өрөө цэвэрлэгээ',
    description: 'Өрөөнүүдийг харж, цэвэрлэгээний ажлыг хийнэ',
    permissions: [P.view, P.roomStatus, P.housekeepingView, P.housekeepingWork],
  },
  {
    key: 'maintenance',
    name: 'Засвар',
    description: 'Засварын захиалгыг харж, гүйцэтгэнэ',
    permissions: [P.view, P.maintenanceView, P.maintenanceWork, P.maintenanceClose],
  },
  {
    key: 'cashier',
    name: 'Кассчин (POS)',
    description: 'Зөвхөн POS: чек нээж, захиалга авч, төлбөр авна',
    permissions: [P.checkView, P.checkWork, P.checkPay, P.tableBookingView, P.shiftWork],
  },
  {
    key: 'kitchen',
    name: 'Гал тогоо',
    description: 'Гал тогоонд ирсэн захиалгыг харж, бэлэн болгоно',
    permissions: [P.kitchenWork],
  },
  {
    key: 'manager',
    name: 'Менежер',
    description: 'Буудлын бүх ажил',
    permissions: Object.values(P).filter((action) => action !== P.propertyAll),
  },
  {
    key: 'accountant',
    name: 'Нягтлан',
    description: 'Данс, төлбөр, касс, зөвшөөрөл, тайлан',
    permissions: accountant,
  },
];
