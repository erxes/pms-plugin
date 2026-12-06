import type { Outputs } from '~/lib/api.ts';

/** A record's own notes, or a related reservation's, group's, room's or guest's. */
export type NoteGroup = Outputs['note']['forRecord']['groups'][number];

export type Note = NoteGroup['notes'][number];

export type NoteSubject = NoteGroup['subject'];

type Relation = NoteGroup['relation'];

/** Important notes first, then newest first; a new list, the given one stays as it was. */
export const sortNotes = <T extends Pick<Note, 'important' | 'createdAt'>>(notes: readonly T[]) =>
  notes.toSorted(
    (a, b) =>
      Number(b.important) - Number(a.important) || b.createdAt.getTime() - a.createdAt.getTime(),
  );

const RELATION_LABELS = {
  own: 'Notes',
  reservation: 'Reservation notes',
  group: 'Group notes',
  room: 'Room notes',
  guest: 'Guest notes',
  folio: 'Folio notes',
} as const satisfies Record<Relation, string>;

/** The heading of a group of notes, in English: the key its translation is under. */
export const relationLabel = (relation: Relation) => RELATION_LABELS[relation];
