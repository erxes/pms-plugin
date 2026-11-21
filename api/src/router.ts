import type { RouterClient } from '@orpc/server';
import { folioProcedures } from '#/modules/folios/folios.ts';
import { paymentProcedures } from '#/modules/folios/payments.ts';
import { receiptProcedures } from '#/modules/folios/receipts.ts';
import { guestProcedures } from '#/modules/guests/guests.ts';
import { housekeepingProcedures } from '#/modules/housekeeping/tasks.ts';
import { calendarProcedures } from '#/modules/inventory/calendar.ts';
import { holdProcedures } from '#/modules/inventory/holds.ts';
import { accommodationProcedures, availabilityProcedures } from '#/modules/inventory/search.ts';
import { maintenanceProcedures } from '#/modules/maintenance/orders.ts';
import { propertyProcedures } from '#/modules/properties/properties.ts';
import { roomTypeProcedures } from '#/modules/properties/roomTypes.ts';
import { ratePlanProcedures } from '#/modules/rates/plans.ts';
import { rateProcedures } from '#/modules/rates/rules.ts';
import { reportProcedures } from '#/modules/reports/reports.ts';
import { createProcedures, holdConfirmProcedures } from '#/modules/reservations/create.ts';
import { lifecycleProcedures } from '#/modules/reservations/lifecycle.ts';
import { modifyProcedures } from '#/modules/reservations/modify.ts';
import { reservationProcedures } from '#/modules/reservations/reservations.ts';
import { blockProcedures } from '#/modules/rooms/blocks.ts';
import { roomProcedures } from '#/modules/rooms/rooms.ts';
import { settingsProcedures } from '#/modules/settings/settings.ts';
import { serviceProcedures } from '#/modules/services/menu.ts';
import { serviceOrderProcedures } from '#/modules/services/orders.ts';
import { checkIn } from '#/modules/stays/checkIn.ts';
import { checkOut } from '#/modules/stays/checkOut.ts';
import { stayProcedures } from '#/modules/stays/stays.ts';
import { websiteAccessProcedures } from '#/modules/website/access.ts';

export const router = {
  settings: settingsProcedures,
  website: websiteAccessProcedures,
  property: propertyProcedures,
  roomType: roomTypeProcedures,
  room: { ...roomProcedures, ...blockProcedures },
  ratePlan: ratePlanProcedures,
  rate: rateProcedures,
  availability: availabilityProcedures,
  accommodation: accommodationProcedures,
  calendar: calendarProcedures,
  inventoryHold: { ...holdProcedures, ...holdConfirmProcedures },
  guest: guestProcedures,
  reservation: {
    ...reservationProcedures,
    ...createProcedures,
    ...lifecycleProcedures,
    ...modifyProcedures,
  },
  stay: { ...stayProcedures, checkIn, checkOut },
  housekeeping: housekeepingProcedures,
  maintenance: maintenanceProcedures,
  service: serviceProcedures,
  serviceOrder: serviceOrderProcedures,
  folio: folioProcedures,
  payment: paymentProcedures,
  receipt: receiptProcedures,
  report: reportProcedures,
};

export type Client = RouterClient<typeof router>;
