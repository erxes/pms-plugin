import { z } from 'zod';
import { NOTE_SUBJECTS, notes } from '#/db/schema/notes.ts';
import { Id } from '#/lib/validation.ts';

/** The record a note is about. */
export const NoteSubject = z.object({ type: z.enum(NOTE_SUBJECTS), id: Id });

export type NoteSubject = z.infer<typeof NoteSubject>;

export type SubjectType = NoteSubject['type'];

export const Body = z.string().trim().min(1).max(2000);

/** A form's optional notes field, written as the record's first note when it is not empty. */
export const NoteText = z.string().trim().max(2000);

/** The Notes field of a form that creates a record: empty adds no note. */
export const FirstNote = z.string().trim().max(2000);

export const Note = z.object({
  id: z.string(),
  subject: NoteSubject,
  body: z.string(),
  important: z.boolean(),
  createdAt: z.date(),
  updatedAt: z.date(),
  createdBy: z.string().nullable(),
  updatedBy: z.string().nullable(),
});

export type Note = z.infer<typeof Note>;

/** Whose notes a group is: the record's own, or a related record's. */
const RELATIONS = ['own', 'reservation', 'group', 'room', 'guest', 'folio'] as const;

export const NoteGroup = z.object({
  subject: NoteSubject,
  /** The reservation number, group name, room number or guest name. */
  label: z.string(),
  relation: z.enum(RELATIONS),
  notes: z.array(Note),
  canWrite: z.boolean(),
});

export const noteColumns = {
  id: notes.id,
  subjectType: notes.subjectType,
  subjectId: notes.subjectId,
  body: notes.body,
  important: notes.important,
  createdAt: notes.createdAt,
  updatedAt: notes.updatedAt,
  createdBy: notes.createdBy,
  updatedBy: notes.updatedBy,
};

type NoteRow = Omit<typeof notes.$inferSelect, 'orgId' | 'propertyId'>;

export const noteOf = ({ subjectType, subjectId, ...row }: NoteRow): Note => ({
  ...row,
  subject: { type: subjectType, id: subjectId },
});
