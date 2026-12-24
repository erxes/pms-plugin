import type { RouterClient } from '@orpc/server';
import { memberProcedures } from '#/modules/access/procedures/members.ts';
import { roleProcedures } from '#/modules/access/procedures/roles.ts';
import { staffProcedures } from '#/modules/access/procedures/staff.ts';
import { approvalProcedures } from '#/modules/approvals/procedures/approvals.ts';
import { auditProcedures } from '#/modules/audit/procedures/audit.ts';
import { accountProcedures } from '#/modules/channels/procedures/accounts.ts';
import { bookingProcedures } from '#/modules/channels/procedures/bookings.ts';
import { connectionProcedures } from '#/modules/channels/procedures/channels.ts';
import { listingProcedures } from '#/modules/channels/procedures/listing.ts';
import { mappingProcedures } from '#/modules/channels/procedures/mapping.ts';
import { sellingProcedures } from '#/modules/channels/procedures/selling.ts';
import { folioProcedures } from '#/modules/folios/procedures/folios.ts';
import { paymentProcedures } from '#/modules/folios/procedures/payments.ts';
import { reconcileBankTransfers } from '#/modules/folios/procedures/bankReconciliation.ts';
import { receiptProcedures } from '#/modules/folios/procedures/receipts.ts';
import { guestProcedures } from '#/modules/guests/procedures/guests.ts';
import { housekeepingProcedures } from '#/modules/housekeeping/procedures/tasks.ts';
import { calendarProcedures } from '#/modules/inventory/procedures/calendar.ts';
import { holdProcedures } from '#/modules/inventory/procedures/holds.ts';
import { oversoldProcedures } from '#/modules/inventory/procedures/oversold.ts';
import {
  accommodationProcedures,
  availabilityProcedures,
} from '#/modules/inventory/procedures/search.ts';
import { deviceProcedures } from '#/modules/devices/procedures/devices.ts';
import { noteProcedures } from '#/modules/notes/procedures/notes.ts';
import { mtoProcedures } from '#/modules/mto/procedures/mto.ts';
import { maintenanceProcedures } from '#/modules/maintenance/procedures/orders.ts';
import { propertyBankTransferProcedures } from '#/modules/properties/procedures/bankTransfer.ts';
import { propertyPaymentProcedures } from '#/modules/properties/procedures/payments.ts';
import { pricingProcedures } from '#/modules/pricing/pricing.ts';
import { propertyProcedures } from '#/modules/properties/procedures/properties.ts';
import {
  removeImported,
  remove as removeProperty,
} from '#/modules/properties/procedures/remove.ts';
import { roomTypeProcedures } from '#/modules/properties/procedures/roomTypes.ts';
import { sitePlanProcedures } from '#/modules/sitePlan/procedures/sitePlan.ts';
import { ratePlanProcedures } from '#/modules/rates/procedures/plans.ts';
import { restrictionProcedures } from '#/modules/rates/procedures/restrictions.ts';
import { rateProcedures } from '#/modules/rates/procedures/rules.ts';
import { reportProcedures } from '#/modules/reports/procedures/reports.ts';
import { dayProcedures } from '#/modules/days/procedures/days.ts';
import { drawerProcedures } from '#/modules/shifts/procedures/drawers.ts';
import { periodProcedures } from '#/modules/shifts/procedures/periods.ts';
import { shiftProcedures } from '#/modules/shifts/procedures/shifts.ts';
import {
  createProcedures,
  holdConfirmProcedures,
} from '#/modules/reservations/procedures/create.ts';
import { groupProcedures } from '#/modules/reservations/procedures/groups.ts';
import { groupStayProcedures } from '#/modules/stays/procedures/groups.ts';
import { historyProcedures } from '#/modules/reservations/procedures/history.ts';
import { importProcedures } from '#/modules/reservations/procedures/import.ts';
import { archiveProcedures } from '#/modules/reservations/procedures/archive.ts';
import { lifecycleProcedures } from '#/modules/reservations/procedures/lifecycle.ts';
import { noShowProcedures } from '#/modules/reservations/procedures/noShow.ts';
import { modifyProcedures } from '#/modules/reservations/procedures/modify.ts';
import { reservationProcedures } from '#/modules/reservations/procedures/reservations.ts';
import { checkProcedures } from '#/modules/restaurant/procedures/checks.ts';
import { kitchenProcedures } from '#/modules/restaurant/procedures/kitchen.ts';
import { tableBookingProcedures } from '#/modules/restaurant/procedures/bookings.ts';
import { outletProcedures } from '#/modules/restaurant/procedures/outlets.ts';
import { blockProcedures } from '#/modules/rooms/procedures/blocks.ts';
import { remove as removeRoomType } from '#/modules/properties/procedures/removeRoomType.ts';
import {
  archive as archiveRoom,
  remove as removeRoom,
  removeMany as removeRooms,
} from '#/modules/rooms/procedures/remove.ts';
import { roomProcedures } from '#/modules/rooms/procedures/rooms.ts';
import { settingsProcedures } from '#/modules/settings/procedures/settings.ts';
import { serviceProcedures } from '#/modules/services/procedures/menu.ts';
import { serviceOrderProcedures } from '#/modules/services/procedures/orders.ts';
import { checkIn } from '#/modules/stays/services/checkIn.ts';
import { checkOut } from '#/modules/stays/services/checkOut.ts';
import { checkOutQuote } from '#/modules/stays/services/checkOutQuote.ts';
import { stayProcedures } from '#/modules/stays/procedures/stays.ts';
import { waitingProcedures } from '#/modules/waiting/procedures/waiting.ts';
import { websiteAccessProcedures } from '#/modules/website/procedures/access.ts';
import { accountingProcedures } from '#/modules/accounting/procedures/refused.ts';

export const router = {
  settings: settingsProcedures,
  staff: staffProcedures,
  role: roleProcedures,
  member: memberProcedures,
  website: websiteAccessProcedures,
  property: {
    ...propertyProcedures,
    ...propertyPaymentProcedures,
    ...propertyBankTransferProcedures,
    remove: removeProperty,
    removeImported,
  },
  roomType: { ...roomTypeProcedures, remove: removeRoomType },
  room: {
    ...roomProcedures,
    ...blockProcedures,
    archive: archiveRoom,
    remove: removeRoom,
    removeMany: removeRooms,
  },
  sitePlan: sitePlanProcedures,
  ratePlan: ratePlanProcedures,
  rate: rateProcedures,
  restriction: restrictionProcedures,
  pricingRule: pricingProcedures,
  availability: availabilityProcedures,
  accommodation: accommodationProcedures,
  calendar: calendarProcedures,
  inventoryHold: { ...holdProcedures, ...holdConfirmProcedures },
  inventory: oversoldProcedures,
  guest: guestProcedures,
  device: deviceProcedures,
  note: noteProcedures,
  reservation: {
    ...reservationProcedures,
    ...createProcedures,
    ...groupProcedures,
    ...lifecycleProcedures,
    ...noShowProcedures,
    ...archiveProcedures,
    ...modifyProcedures,
    ...importProcedures,
    ...historyProcedures,
  },
  stay: { ...stayProcedures, ...groupStayProcedures, checkIn, checkOut, checkOutQuote },
  housekeeping: housekeepingProcedures,
  maintenance: maintenanceProcedures,
  service: serviceProcedures,
  serviceOrder: serviceOrderProcedures,
  outlet: outletProcedures,
  check: checkProcedures,
  kitchen: kitchenProcedures,
  tableBooking: tableBookingProcedures,
  folio: folioProcedures,
  payment: { ...paymentProcedures, reconcileBankTransfers },
  approval: approvalProcedures,
  receipt: receiptProcedures,
  report: reportProcedures,
  day: dayProcedures,
  drawer: drawerProcedures,
  shiftPeriod: periodProcedures,
  shift: shiftProcedures,
  waiting: waitingProcedures,
  channel: {
    ...accountProcedures,
    ...connectionProcedures,
    ...mappingProcedures,
    ...sellingProcedures,
  },
  channelBooking: bookingProcedures,
  channelListing: listingProcedures,
  mto: mtoProcedures,
  audit: auditProcedures,
  accounting: accountingProcedures,
};

export type Client = RouterClient<typeof router>;
