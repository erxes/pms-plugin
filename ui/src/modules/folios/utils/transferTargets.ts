import type { FolioDetail, FolioListed } from '~/lib/api.ts';

type StayFolio = Pick<FolioDetail['stayFolios'][number], 'id' | 'number' | 'name' | 'closedAt'>;

type Current = Pick<FolioDetail, 'id' | 'currency' | 'groupId' | 'reservationGroupId'> & {
  stayFolios: StayFolio[];
};

type Open = Pick<
  FolioListed,
  | 'id'
  | 'number'
  | 'currency'
  | 'reservationId'
  | 'groupId'
  | 'reservationGroupId'
  | 'customerName'
  | 'groupName'
  | 'roomNumber'
>;

/** How the list names folios, in the member's language. */
export interface TargetWords {
  /** A folio of the same stay, by the name the desk gave it. */
  stayName: (folio: StayFolio) => string;
  room: (number: string) => string;
  master: string;
  walkIn: string;
}

const groupOf = (folio: Pick<Open, 'groupId' | 'reservationGroupId'>) =>
  folio.groupId ?? folio.reservationGroupId;

const byRoom = (a: Open, b: Open) =>
  (a.roomNumber ?? '￿').localeCompare(b.roomNumber ?? '￿', undefined, {
    numeric: true,
  }) || a.number.localeCompare(b.number, undefined, { numeric: true });

/**
 * The open folios a charge on `folio` can move to, as `[id, name]` in the order the desk looks
 * for them: the stay's own folios, then the rest of its group, then every other guest by room.
 * Each other guest's folio says whose it is and which room, so two alike never read the same.
 */
export const transferTargets = (
  folio: Current,
  open: Open[],
  words: TargetWords,
): [string, string][] => {
  const stay = folio.stayFolios.filter((other) => other.id !== folio.id && !other.closedAt);
  const taken = new Set([folio.id, ...stay.map((other) => other.id)]);
  const group = groupOf(folio);
  const others = open.filter((other) => !taken.has(other.id) && other.currency === folio.currency);
  const inGroup = (other: Open) => group !== null && groupOf(other) === group;

  const nameOf = (other: Open) =>
    [
      other.number,
      other.customerName ?? other.groupName ?? (other.reservationId ? null : words.walkIn),
      other.roomNumber && words.room(other.roomNumber),
      other.reservationId === null && other.groupId ? words.master : null,
    ]
      .filter(Boolean)
      .join(' · ');

  return [
    ...stay.map((other): [string, string] => [other.id, words.stayName(other)]),
    ...others
      .filter(inGroup)
      .toSorted(byRoom)
      .map((other): [string, string] => [other.id, nameOf(other)]),
    ...others
      .filter((other) => !inGroup(other))
      .toSorted(byRoom)
      .map((other): [string, string] => [other.id, nameOf(other)]),
  ];
};
