import type { RecordFields } from './types.ts';

/** The hotel's set-up: property, settings, room types, rooms, rates, restrictions and staff. */
export const SETUP_FIELDS = {
  property: {},
  property_settings: {},
  room_type: {},
  room: {},
  rate_plan: {},
  rate: {},
  restriction: {},
  member_property: {},
} satisfies Record<string, RecordFields>;
