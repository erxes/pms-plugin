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
  stored,
  properties,
  access,
}: {
  requested: string | null;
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

  if (requested) {
    return known(requested) ? { kind: 'chosen', id: requested } : { kind: 'not-found', requested };
  }

  if (stored && known(stored)) return { kind: 'chosen', id: stored };

  const [first] = properties;

  if (!first) return { kind: 'none' };

  // Nothing stored yet starts in the first property; a stored one that is gone starts there
  // only when it is the one property there is.
  return !stored || properties.length === 1 ? { kind: 'chosen', id: first.id } : { kind: 'none' };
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

/** Cached queries that hold no property's records, so a switch keeps them. */
export const KEEP_ON_SWITCH: readonly string[][] = [
  ['pms', 'property', 'list'],
  ['pms', 'settings', 'me'],
];

export const keptOnSwitch = (queryKey: readonly unknown[]): boolean =>
  KEEP_ON_SWITCH.some((kept) => kept.every((part, index) => queryKey[index] === part));

/** A record shown, saved or acted on in a property must be that property's. */
export const recordBelongs = (record: { propertyId: string } | undefined, propertyId: string) =>
  record !== undefined && record.propertyId === propertyId;
