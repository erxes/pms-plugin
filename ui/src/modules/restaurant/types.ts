import type { Inputs, Outputs } from '~/lib/api.ts';

export type CheckRecord = Outputs['check']['get'];

export type CheckListed = Outputs['check']['list']['items'][number];

export type CheckLine = CheckRecord['lines'][number];

export type Outlet = Outputs['outlet']['get'];

export type OutletTable = Outputs['outlet']['tables'][number];

export type Hall = Outputs['outlet']['halls'][number];

/** A hall with the tables on its floor plan. */
export type Floor = Outputs['outlet']['hall'];

export type FloorTable = Floor['tables'][number];

export type Fixture = Floor['fixtures'][number];

export type FixtureKind = Fixture['kind'];

export type FixtureTone = Fixture['tone'];

export type TableBooking = Outputs['tableBooking']['get'];

export type TableBookingStatus = TableBooking['status'];

export type FreeTables = Outputs['tableBooking']['free'];

export type OutletItem = Outputs['outlet']['items'][number];

export type KitchenTicket = Outputs['kitchen']['tickets'][number];

export type KitchenRoomOrder = Outputs['kitchen']['roomOrders'][number];

export type DaySummary = Outputs['check']['summary'];

export type DietaryTag = NonNullable<Inputs['outlet']['updateItem']['dietary']>[number];

export const DIETARY_TAGS = [
  'vegetarian',
  'vegan',
  'spicy',
  'gluten_free',
  'nuts',
] as const satisfies DietaryTag[];

/** What a menu line's sections save; null for a member who may not change the menu. */
export type SaveMenuItem =
  | ((fields: Omit<Inputs['outlet']['updateItem'], 'id'>, onFailed?: () => void) => void)
  | null;

export const CHECK_STATUSES = ['open', 'closed', 'voided'] as const satisfies NonNullable<
  Inputs['check']['list']['statuses']
>;
