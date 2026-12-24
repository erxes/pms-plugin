import type { Outputs } from '~/lib/api.ts';

/** A property's land from above: its landmarks, and the rooms that stand on it. */
export type SitePlan = Outputs['sitePlan']['get'];

/** Where a room stands on the plan. */
export type House = SitePlan['places'][number];

export type HouseKind = House['kind'];

export type Landmark = SitePlan['landmarks'][number];

export type LandmarkKind = Landmark['kind'];

export type SiteRoom = Outputs['room']['list']['items'][number];
