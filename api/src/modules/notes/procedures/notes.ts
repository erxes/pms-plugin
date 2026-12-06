import { z } from 'zod';
import { needs, reads, writes } from '#/orpc.ts';
import { Id } from '#/lib/validation.ts';
import { Body, Note, NoteGroup, NoteSubject } from '../models/model.ts';
import { addNote, changeNote, lockNote, notesOf, removeNote } from '../services/notes.ts';
import { recordOf } from '../services/records.ts';
import { relatedOf } from '../services/related.ts';
import {
  assertCanWrite,
  canView,
  canWrite,
  RIGHTS,
  subjectOf,
  VIEW_PERMISSIONS,
  WRITE_PERMISSIONS,
} from '../services/subjects.ts';

const forRecord = reads(VIEW_PERMISSIONS)
  .route({
    summary:
      "List a record's staff notes, then the notes of its related reservation, group, room and guests, important first",
  })
  .input(z.object({ subject: NoteSubject }))
  .output(z.object({ groups: z.array(NoteGroup) }))
  .handler(async ({ input: { subject }, context: { tx, member } }) => {
    needs(member, RIGHTS[subject.type].view, 'see these notes');
    const own = await subjectOf(tx, subject);
    const related = (await relatedOf(tx, subject)).filter((one) => canView(member, one.type));
    const notesFor = await notesOf(tx, [subject, ...related]);
    const withNotes = related.filter((one) => notesFor(one).length > 0);

    const labels = await Promise.all(
      withNotes.map(async (one) => (await recordOf(tx, one))?.label ?? ''),
    );

    return {
      groups: [
        {
          subject,
          label: own.label,
          relation: 'own' as const,
          notes: notesFor(subject),
          canWrite: canWrite(member, subject.type),
        },
        ...withNotes.map((one, index) => ({
          subject: one,
          label: labels[index] ?? '',
          relation: one.type,
          notes: notesFor(one),
          canWrite: canWrite(member, one.type),
        })),
      ],
    };
  });

const add = writes(WRITE_PERMISSIONS)
  .route({ summary: 'Add a staff note to a record, optionally marked important' })
  .input(z.object({ subject: NoteSubject, body: Body, important: z.boolean().default(false) }))
  .output(Note)
  .handler(({ input, context: { tx, member } }) => {
    assertCanWrite(member, input.subject.type);

    return addNote(tx, member, input);
  });

const update = writes(WRITE_PERMISSIONS)
  .route({ summary: "Change a staff note's text or whether it is important" })
  .input(z.object({ id: Id, body: Body.optional(), important: z.boolean().optional() }))
  .output(Note)
  .handler(async ({ input: { id, ...change }, context: { tx, member } }) => {
    const { note } = await lockNote(tx, id);

    assertCanWrite(member, note.subject.type);

    return changeNote(tx, member, id, change);
  });

const remove = writes(WRITE_PERMISSIONS)
  .route({ summary: 'Delete a staff note' })
  .input(z.object({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(async ({ input: { id }, context: { tx, member } }) => {
    const { note } = await lockNote(tx, id);

    assertCanWrite(member, note.subject.type);

    return removeNote(tx, member, id);
  });

export const noteProcedures = { forRecord, add, update, remove };
