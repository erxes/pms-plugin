import type { RecordFields } from './types.ts';

/** Money and the day: folios, charges, payments, day closes, restaurant checks, drawers and shifts. */
export const MONEY_FIELDS = {
  folio: {},
  charge: {},
  payment: {},
  day_close: {},
  check: {},
  check_line: {},
  cash_drawer: {},
  shift: {},
  drawer_movement: {},
} satisfies Record<string, RecordFields>;
