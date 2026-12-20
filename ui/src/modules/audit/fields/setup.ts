import type { Plan } from '@/rates/types/plan.ts';
import type { Restriction } from '@/rates/types/restriction.ts';
import type { Property, Room, RoomType, Settings } from '~/lib/api.ts';
import type { RecordFields } from './types.ts';

const PROPERTY_TYPES = {
  hotel: 'Hotel',
  resort: 'Resort',
  camp: 'Camp',
  apartment: 'Apartment',
  serviced_apartment: 'Serviced apartment',
  guesthouse: 'Guesthouse',
  other: 'Other',
} satisfies Record<Property['type'], string>;

const PROPERTY_STATUSES = {
  active: 'Active',
  archived: 'Archived',
} satisfies Record<Property['status'], string>;

const NO_SHOW_CHARGES = {
  none: 'Nothing',
  first_night: 'First night',
  full: 'Whole stay',
} satisfies Record<Settings['noShowCharge'], string>;

const GUEST_DETAILS = {
  phone: 'Phone',
  email: 'Email',
  nationality: 'Nationality',
  document: 'ID document',
} satisfies Record<Settings['requiredGuestDetails'][number], string>;

const PAYMENT_METHODS = {
  cash: 'Cash',
  card: 'Card',
  bank_transfer: 'Bank transfer',
  invoice: 'Online payment',
  other: 'Other',
} satisfies Record<Settings['paymentMethods'][number], string>;

const MEAL_PLANS = {
  room_only: 'Room only',
  breakfast: 'Breakfast',
  half_board: 'Half board',
  full_board: 'Full board',
  all_inclusive: 'All inclusive',
} satisfies Record<Plan['mealPlan'], string>;

/** Postgres's weekday numbers: 0 is Sunday. */
const WEEKDAYS = {
  0: 'Sunday',
  1: 'Monday',
  2: 'Tuesday',
  3: 'Wednesday',
  4: 'Thursday',
  5: 'Friday',
  6: 'Saturday',
};

/** The columns a property and its settings share; a property's own value overrides its settings'. */
const PROPERTY_RULES = {
  hold_minutes: { label: 'Hold minutes', kind: { kind: 'number' } },
  check_in_time: { label: 'Check-in from', kind: { kind: 'time' } },
  check_out_time: { label: 'Check-out by', kind: { kind: 'time' } },
  tax_percent: { label: 'Tax rate', kind: { kind: 'percent' } },
  tax_included: { label: 'Prices include tax', kind: { kind: 'boolean' } },
  require_inspection: { label: 'Inspect rooms after cleaning', kind: { kind: 'boolean' } },
  day_closes_at: { label: 'Day closes at', kind: { kind: 'time' } },
  auto_no_show: { label: 'Mark no-shows when the day closes', kind: { kind: 'boolean' } },
  required_guest_details: {
    label: 'Needed before check-in',
    kind: { kind: 'list', of: { kind: 'enum', values: GUEST_DETAILS } },
  },
  reservation_prefix: { label: 'Reservation prefix', kind: { kind: 'text' } },
  folio_prefix: { label: 'Folio prefix', kind: { kind: 'text' } },
  maintenance_prefix: { label: 'Maintenance prefix', kind: { kind: 'text' } },
  check_prefix: { label: 'Check prefix', kind: { kind: 'text' } },
} satisfies RecordFields;

const property = {
  code: { label: 'Code', kind: { kind: 'text' } },
  name: { label: 'Name', kind: { kind: 'text' } },
  type: { label: 'Type', kind: { kind: 'enum', values: PROPERTY_TYPES } },
  description: { label: 'Description', kind: { kind: 'text' } },
  address: { label: 'Address', kind: { kind: 'text' } },
  city: { label: 'City', kind: { kind: 'text' } },
  country: { label: 'Country', kind: { kind: 'text' } },
  region: { label: 'Region', kind: { kind: 'text' } },
  postal_code: { label: 'Postal code', kind: { kind: 'text' } },
  latitude: { label: 'Latitude', kind: { kind: 'number' } },
  longitude: { label: 'Longitude', kind: { kind: 'number' } },
  star_rating: { label: 'Star rating', kind: { kind: 'number' } },
  phone: { label: 'Phone', kind: { kind: 'text' } },
  email: { label: 'Email', kind: { kind: 'text' } },
  timezone: { label: 'Time zone', kind: { kind: 'text' } },
  currency: { label: 'Currency', kind: { kind: 'text' } },
  amenities: { label: 'Amenities', kind: { kind: 'list', of: { kind: 'text' } } },
  policies: { label: 'Policies', kind: { kind: 'text' } },
  translations: { label: 'Translations', kind: { kind: 'changed' } },
  status: { label: 'Status', kind: { kind: 'enum', values: PROPERTY_STATUSES } },
  archived_at: { label: 'Archived at', kind: { kind: 'datetime' } },
  ...PROPERTY_RULES,
  payment_gateway_ids: { label: 'Payment accounts', kind: { kind: 'changed' } },
  no_receipt_gateway_ids: { label: 'Accounts without eBarimt', kind: { kind: 'changed' } },
  ebarimt_id: { label: 'eBarimt', kind: { kind: 'changed' } },
  bank_transfer_on: { label: 'Bank transfer', kind: { kind: 'boolean' } },
  created_by: { label: 'Created by', kind: { kind: 'member' } },
} satisfies RecordFields;

const property_settings = {
  property_id: { label: 'Property', kind: { kind: 'ref', to: 'property' } },
  ...PROPERTY_RULES,
  reservation_number_format: { label: 'Reservation number format', kind: { kind: 'changed' } },
  reservation_number_digits: { label: 'Counter digits', kind: { kind: 'number' } },
  settle_at_check_out: { label: 'Settle the bill at check-out', kind: { kind: 'boolean' } },
  no_show_charge: { label: 'No-show fee', kind: { kind: 'enum', values: NO_SHOW_CHARGES } },
  occupancy_base: {
    label: 'Count occupancy against',
    kind: {
      kind: 'enum',
      values: { sellable: 'Sellable rooms', all: 'All rooms' } satisfies Record<
        Settings['occupancyBase'],
        string
      >,
    },
  },
  cancellation_policy: { label: 'Cancellation fee', kind: { kind: 'changed' } },
  payment_methods: {
    label: 'Payment methods',
    kind: { kind: 'list', of: { kind: 'enum', values: PAYMENT_METHODS } },
  },
  notifications: { label: 'Notifications', kind: { kind: 'changed' } },
  guest_messages: { label: 'Messages to guests', kind: { kind: 'changed' } },
  cash_shifts: { label: 'Use cash shifts', kind: { kind: 'boolean' } },
  cash_currencies: { label: 'Foreign cash', kind: { kind: 'list', of: { kind: 'text' } } },
  approval_limit: { label: 'Approval limit', kind: { kind: 'money' } },
} satisfies RecordFields;

const room_type = {
  property_id: { label: 'Property', kind: { kind: 'ref', to: 'property' } },
  code: { label: 'Code', kind: { kind: 'text' } },
  name: { label: 'Name', kind: { kind: 'text' } },
  description: { label: 'Description', kind: { kind: 'text' } },
  base_occupancy: { label: 'Guests in the price', kind: { kind: 'number' } },
  max_adults: { label: 'Most adults', kind: { kind: 'number' } },
  max_children: { label: 'Most children', kind: { kind: 'number' } },
  max_occupancy: { label: 'Most guests', kind: { kind: 'number' } },
  bed_configuration: { label: 'Beds', kind: { kind: 'text' } },
  size_sqm: { label: 'Size in m²', kind: { kind: 'number' } },
  amenities: { label: 'Amenities', kind: { kind: 'list', of: { kind: 'text' } } },
  cleaning_checklist: { label: 'Cleaning checklist', kind: { kind: 'list', of: { kind: 'text' } } },
  translations: { label: 'Translations', kind: { kind: 'changed' } },
  status: {
    label: 'Status',
    kind: {
      kind: 'enum',
      values: { active: 'Active', inactive: 'Inactive' } satisfies Record<
        RoomType['status'],
        string
      >,
    },
  },
  /** The core product PMS makes for the room type itself; no member picks it. */
  product_id: { label: 'Product', kind: { kind: 'hidden' } },
} satisfies RecordFields;

const room = {
  property_id: { label: 'Property', kind: { kind: 'ref', to: 'property' } },
  room_type_id: { label: 'Room type', kind: { kind: 'ref', to: 'room_type' } },
  number: { label: 'Number', kind: { kind: 'text' } },
  building: { label: 'Building', kind: { kind: 'text' } },
  floor: { label: 'Floor', kind: { kind: 'text' } },
  status: {
    label: 'Status',
    kind: {
      kind: 'enum',
      values: {
        vacant_clean: 'Vacant clean',
        vacant_dirty: 'Vacant dirty',
        occupied: 'Occupied',
        inspected: 'Inspected',
      } satisfies Record<Room['status'], string>,
    },
  },
  sellable: { label: 'Sellable', kind: { kind: 'boolean' } },
  notes: { label: 'Notes', kind: { kind: 'text' } },
  archived_at: { label: 'Archived at', kind: { kind: 'datetime' } },
} satisfies RecordFields;

const rate_plan = {
  property_id: { label: 'Property', kind: { kind: 'ref', to: 'property' } },
  code: { label: 'Code', kind: { kind: 'text' } },
  name: { label: 'Name', kind: { kind: 'text' } },
  description: { label: 'Description', kind: { kind: 'text' } },
  translations: { label: 'Translations', kind: { kind: 'changed' } },
  meal_plan: { label: 'Meals', kind: { kind: 'enum', values: MEAL_PLANS } },
  min_stay: { label: 'Min stay', kind: { kind: 'number' } },
  max_stay: { label: 'Max stay', kind: { kind: 'number' } },
  deposit_percent: { label: 'Deposit', kind: { kind: 'percent' } },
  cancellation_policy: { label: 'Cancellation fee', kind: { kind: 'changed' } },
  no_show_charge: { label: 'No-show fee', kind: { kind: 'enum', values: NO_SHOW_CHARGES } },
  parent_id: { label: 'Prices from', kind: { kind: 'ref', to: 'rate_plan' } },
  adjust_percent: { label: 'Adjust by', kind: { kind: 'percent' } },
  status: {
    label: 'Status',
    kind: {
      kind: 'enum',
      values: { draft: 'Draft', active: 'Active', inactive: 'Inactive' } satisfies Record<
        Plan['status'],
        string
      >,
    },
  },
  created_by: { label: 'Created by', kind: { kind: 'member' } },
} satisfies RecordFields;

const rate = {
  rate_plan_id: { label: 'Rate plan', kind: { kind: 'ref', to: 'rate_plan' } },
  room_type_id: { label: 'Room type', kind: { kind: 'ref', to: 'room_type' } },
  amount: { label: 'Per night', kind: { kind: 'money' } },
  extra_adult: { label: 'Extra adult', kind: { kind: 'money' } },
  extra_child: { label: 'Extra child', kind: { kind: 'money' } },
  date_from: { label: 'Start date', kind: { kind: 'date' } },
  date_to: { label: 'End date', kind: { kind: 'date' } },
  days_of_week: {
    label: 'Weekdays',
    kind: { kind: 'list', of: { kind: 'enum', values: WEEKDAYS } },
  },
} satisfies RecordFields;

const restriction = {
  property_id: { label: 'Property', kind: { kind: 'ref', to: 'property' } },
  rate_plan_id: { label: 'Rate plan', kind: { kind: 'ref', to: 'rate_plan' } },
  room_type_id: { label: 'Room type', kind: { kind: 'ref', to: 'room_type' } },
  applies_to: {
    label: 'Applies to',
    kind: {
      kind: 'enum',
      values: { everywhere: 'All bookings', channels: 'Channel bookings only' } satisfies Record<
        Restriction['appliesTo'],
        string
      >,
    },
  },
  date_from: { label: 'Start date', kind: { kind: 'date' } },
  date_to: { label: 'End date', kind: { kind: 'date' } },
  days_of_week: {
    label: 'Weekdays',
    kind: { kind: 'list', of: { kind: 'enum', values: WEEKDAYS } },
  },
  stop_sell: { label: 'Stop sell', kind: { kind: 'boolean' } },
  closed_to_arrival: { label: 'Closed to arrival', kind: { kind: 'boolean' } },
  closed_to_departure: { label: 'Closed to departure', kind: { kind: 'boolean' } },
  min_stay: { label: 'Min stay', kind: { kind: 'number' } },
  max_stay: { label: 'Max stay', kind: { kind: 'number' } },
  created_by: { label: 'Created by', kind: { kind: 'member' } },
} satisfies RecordFields;

const member_property = {
  user_id: { label: 'Member', kind: { kind: 'member' } },
  property_id: { label: 'Property', kind: { kind: 'ref', to: 'property' } },
} satisfies RecordFields;

/** The hotel's set-up: property, settings, room types, rooms, rates, restrictions and staff. */
export const SETUP_FIELDS = {
  property,
  property_settings,
  room_type,
  room,
  rate_plan,
  rate,
  restriction,
  member_property,
} satisfies Record<string, RecordFields>;
