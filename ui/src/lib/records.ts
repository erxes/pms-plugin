import { PLUGIN } from '~/orpc.ts';

const record = <const Name extends string>(name: Name, page: string) => ({
  type: `${PLUGIN}:${name}` as const,
  timeline: `${PLUGIN}.${name}`,
  path: (id: string) => `/${PLUGIN}/${page}/${encodeURIComponent(id)}`,
});

export const RECORDS = {
  reservation: record('reservation', 'reservations'),
  folio: record('folio', 'folios'),
  room: record('room', 'rooms'),
  housekeepingTask: record('housekeeping_task', 'housekeeping'),
  maintenanceOrder: record('maintenance_order', 'maintenance'),
  service: record('service', 'services'),
  serviceOrder: record('service_order', 'service-orders'),
  check: record('check', 'checks'),
  outlet: record('outlet', 'outlets'),
  hall: record('outlet_hall', 'floor-plans'),
  tableBooking: record('table_booking', 'table-bookings'),
  menuItem: record('outlet_item', 'menu'),
  menuCategory: record('menu_category', 'menu-categories'),
  pricingRule: record('pricing_rule', 'pricing'),
  ratePlan: record('rate_plan', 'rates'),
  rateRestriction: record('rate_restriction', 'rate-restrictions'),
  channel: record('channel', 'channels'),
  channelBooking: record('channel_booking', 'channel-bookings'),
  shift: record('cash_shift', 'shifts'),
  approval: record('approval', 'approvals'),
  property: record('property', 'properties'),
  roomType: record('room_type', 'room-types'),
  mtoJob: record('mto_job', 'mto/jobs'),
  staff: record('staff', 'staff'),
  role: record('role', 'roles'),
};

export const CUSTOMER_TYPE = 'core:customer';
export const COMPANY_TYPE = 'core:company';
