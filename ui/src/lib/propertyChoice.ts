import { partialMatchKey, type QueryKey } from '@tanstack/react-query';

/**
 * Which property the UI works in. It never quietly swaps one property for another: a link to a
 * property the member cannot see says so, and a stale stored choice among several properties
 * asks the member to pick, since showing another property's records as if they were the
 * requested one's is worse than showing none.
 */
export type PropertyChoice =
  | { kind: 'chosen'; id: string }
  | { kind: 'unassigned' }
  | { kind: 'not-found'; requested: string }
  | { kind: 'none' };

export const resolveProperty = ({
  requested,
  current,
  stored,
  properties,
  access,
}: {
  requested: string | null;
  /** This tab's own property; it stays until a switch moves it. */
  current: string | null;
  /** The property chosen last in any tab: where a new tab starts. */
  stored: string | null;
  properties: { id: string }[];
  access: { all: boolean; propertyId: string | null };
}): PropertyChoice => {
  const known = (id: string | null) => properties.some((property) => property.id === id);

  if (!access.all) {
    // A member who works in one property works only there, whatever the link or memory says.
    if (!access.propertyId) return { kind: 'unassigned' };

    return known(access.propertyId)
      ? { kind: 'chosen', id: access.propertyId }
      : { kind: 'not-found', requested: access.propertyId };
  }

  if (requested && !known(requested)) return { kind: 'not-found', requested };

  // A link to another property moves the tab only through a switch, which asks about unsaved
  // edits first; a new tab simply opens where the link points.
  if (current && known(current)) return { kind: 'chosen', id: current };

  if (requested) return { kind: 'chosen', id: requested };

  const remembered = current ?? stored;

  if (remembered && known(remembered)) return { kind: 'chosen', id: remembered };

  const [first] = properties;

  if (!first) return { kind: 'none' };

  // Nothing stored yet starts in the first property; a stored one that is gone starts there
  // only when it is the one property there is.
  return !remembered || properties.length === 1
    ? { kind: 'chosen', id: first.id }
    : { kind: 'none' };
};

/** Search params that belong to one property's records, dropped when the property changes. */
const BOUND_TO_PROPERTY = [
  'panel',
  'view',
  'advanced',
  'searchValue',
  'outlet',
  'hall',
  'posView',
  'queue',
  'rooms',
];

const PROPERTY_PARAM = 'property';

export const paramsAfterSwitch = (params: URLSearchParams, propertyId: string): URLSearchParams => {
  const next = new URLSearchParams(params);

  for (const key of BOUND_TO_PROPERTY) next.delete(key);
  next.set(PROPERTY_PARAM, propertyId);

  return next;
};

/**
 * Whether a switch drops a cached query: the plugin's (`plugin`, oRPC's root key) unless it holds
 * no property's records (`kept`, oRPC keys such as the property list's). Core's queries share the
 * cache and stay.
 */
export const forgottenOnSwitch = (
  queryKey: QueryKey,
  { plugin, kept }: { plugin: QueryKey; kept: readonly QueryKey[] },
): boolean =>
  partialMatchKey(queryKey, plugin) && !kept.some((key) => partialMatchKey(queryKey, key));
