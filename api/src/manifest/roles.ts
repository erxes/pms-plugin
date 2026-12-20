import type { Permission, PERMISSIONS } from '#/core.ts';

/**
 * What the desk does: reservations, stays, folios, payments, its cash shift and the night audit
 * with its reports, and the rooms it sells: their status, blocks and the repairs that free them.
 */
const frontDesk = (P: typeof PERMISSIONS): Permission[] => [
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

/** The hotel's own jobs: the desk, rooms, maintenance and services. */
const hotelRoles = (P: typeof PERMISSIONS) => {
  return [
    {
      key: 'front_desk',
      label: 'Front desk',
      description: 'Reservations, check-in, check-out and guest folios',
      permissions: frontDesk(P),
    },
    {
      key: 'housekeeper',
      label: 'Housekeeper',
      description: 'Sees rooms, does cleaning tasks and marks rooms clean or dirty',
      permissions: [P.view, P.roomStatus, P.housekeepingView, P.housekeepingWork],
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
        P.maintenanceClose,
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
      description: 'Does the services guests order and the cleaning tasks given to them',
      permissions: [P.view, P.serviceView, P.serviceWork, P.housekeepingView, P.housekeepingWork],
    },
  ];
};

/** The back office: rates and channels, the books, reports and the audit log of every change. */
const officeRoles = (P: typeof PERMISSIONS) => [
  {
    key: 'revenue_manager',
    label: 'Revenue manager',
    description: 'Rates, channels, reports and price overrides',
    permissions: [
      P.view,
      P.rateManage,
      P.ratePublish,
      P.reservationView,
      P.reservationManage,
      P.priceOverride,
      P.folioView,
      P.reportView,
      P.auditView,
      P.approvalDecide,
      P.channelView,
      P.channelManage,
    ],
  },
  {
    key: 'accountant',
    label: 'Accountant',
    description: 'Folios, payments, cash shifts, approvals, reports and the audit log',
    permissions: [
      P.view,
      P.reservationView,
      P.guestView,
      P.folioView,
      P.folioAdjust,
      P.folioClose,
      P.paymentManage,
      P.approvalDecide,
      P.shiftWork,
      P.shiftManage,
      P.reportView,
      P.auditView,
    ],
  },
];

/** The restaurants' and bars' jobs: floor staff, hosts, their manager and the kitchen. */
const restaurantRoles = (P: typeof PERMISSIONS) => {
  return [
    {
      key: 'restaurant_staff',
      label: 'Restaurant staff',
      description: 'Opens checks, charges them to rooms and takes payment for them',
      permissions: [
        P.view,
        P.checkView,
        P.checkWork,
        P.tableBookingView,
        P.folioView,
        P.paymentManage,
        P.shiftWork,
      ],
    },
    {
      key: 'restaurant_host',
      label: 'Restaurant host',
      description: 'Books tables and seats guests',
      permissions: [P.view, P.tableBookingView, P.tableBookingManage],
    },
    {
      key: 'restaurant_manager',
      label: 'Restaurant manager',
      description: 'Menus, floor plans, table bookings, discounts and the restaurant’s reports',
      permissions: [
        P.view,
        P.outletManage,
        P.hallManage,
        P.checkView,
        P.checkWork,
        P.checkDiscount,
        P.approvalDecide,
        P.kitchenWork,
        P.tableBookingView,
        P.tableBookingManage,
        P.folioView,
        P.paymentManage,
        P.shiftWork,
        P.shiftManage,
        P.reportView,
      ],
    },
    {
      key: 'kitchen_staff',
      label: 'Kitchen staff',
      description: 'Sees the orders sent to the kitchen and marks them ready',
      permissions: [P.view, P.kitchenWork],
    },
  ];
};

/**
 * The ready-made roles core offers when a member's role is set up: each a job at the hotel with
 * the permissions it needs. Given the permissions, so this file needs nothing of core's at load.
 */
export const permissionSetsOf = (P: typeof PERMISSIONS) => [
  ...hotelRoles(P),
  ...officeRoles(P),
  ...restaurantRoles(P),
];
