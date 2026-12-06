import type { Outputs } from '~/lib/api.ts';

/** A record's own notes, or a related reservation's, group's, room's or guest's. */
export type NoteGroup = Outputs['note']['forRecord']['groups'][number];

export type Note = NoteGroup['notes'][number];

export type NoteSubject = NoteGroup['subject'];

/** Whether a booking or its group has notes, and whether one of them is important. */
export type NoteMark = Outputs['calendar']['grid']['noteMarks'][string];

type Relation = NoteGroup['relation'];

type Dated = Pick<Note, 'important' | 'createdAt'>;

const newest = (a: Dated, b: Dated) => b.createdAt.getTime() - a.createdAt.getTime();

/**
 * The order a record's notes are shown in. Every important note comes first, the record's own
 * before its related records', each part newest first, with the group it came from. Then the
 * record's own other notes, then each related record's, newest first; a related record left
 * with none is dropped.
 */
export const arrangeNotes = <N extends Dated, G extends { relation: Relation }>(
  groups: readonly (G & { notes: readonly N[] })[],
) => {
  type Group = (typeof groups)[number];

  const own = groups.filter((group) => group.relation === 'own');
  const related = groups.filter((group) => group.relation !== 'own');

  const importantOf = (part: Group[]) =>
    part
      .flatMap((group) =>
        group.notes.filter((note) => note.important).map((note) => ({ note, group })),
      )
      .toSorted((a, b) => newest(a.note, b.note));

  const plainOf = (group: Group) => group.notes.filter((note) => !note.important).toSorted(newest);

  return {
    important: [...importantOf(own), ...importantOf(related)],
    own: own.flatMap(plainOf),
    related: related
      .map((group) => ({ group, notes: plainOf(group) }))
      .filter(({ notes }) => notes.length > 0),
  };
};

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
