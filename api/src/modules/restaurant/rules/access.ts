import { PERMISSIONS } from '#/core.ts';

/**
 * What lets a member read the POS's outlets, menus, halls, tables and properties: viewing PMS,
 * or working its tills or kitchen, so a cashier or cook needs nothing else.
 */
export const POS_READS = [
  PERMISSIONS.view,
  PERMISSIONS.checkWork,
  PERMISSIONS.kitchenWork,
] as const;

/** POS_READS, or any other work of the till: its checks, table bookings and cash shifts. */
export const TILL_READS = [
  ...POS_READS,
  PERMISSIONS.checkView,
  PERMISSIONS.tableBookingView,
  PERMISSIONS.shiftWork,
  PERMISSIONS.shiftManage,
] as const;
