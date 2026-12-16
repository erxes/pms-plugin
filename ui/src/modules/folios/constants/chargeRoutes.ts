import type { FolioDetail } from '~/lib/api.ts';

type Route = FolioDetail['routes'][number];

/** The kinds of charge a stay's split folio can take, each with what the desk reads it as. */
export const CHARGE_ROUTES = [
  { route: 'room', label: 'Room nights' },
  { route: 'restaurant', label: 'Restaurant' },
  { route: 'service', label: 'Services' },
  { route: 'extra', label: 'Other charges' },
] as const satisfies readonly { route: Route; label: string }[];
