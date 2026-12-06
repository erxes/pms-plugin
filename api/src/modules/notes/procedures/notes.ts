import { z } from 'zod';
import { needs, reads, writes } from '#/orpc.ts';
import { Id } from '#/lib/validation.ts';
import { ofNote, ofSubject, Within } from '#/modules/access/scope.ts';
import { Body, Note, NoteGroup, NoteSubject } from '../models/model.ts';
import { addNote, changeNote, notesOf, removeNote } from '../services/notes.ts';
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
  .use(ofSubject)
  .route({
    summary:
      "List a record's staff notes, then the notes of its related reservation, group, room and guests, important first",
  })
  .input(z.object({ subject: NoteSubject, propertyId: Id }))
  .output(z.object({ groups: z.array(NoteGroup) }))
  .handler(async ({ input: { subject, propertyId }, context: { tx, member } }) => {
    needs(member, RIGHTS[subject.type].view, 'see these notes');
    const own = await subjectOf(tx, subject, propertyId);
    const related = (await relatedOf(tx, subject)).filter((one) => canView(member, one.type));
    const notesFor = await notesOf(tx, [subject, ...related], propertyId);
    const withNotes = related.filter((one) => notesFor(one).length > 0);

    return {
      groups: [
        {
          subject,
          label: own.label,
          relation: 'own' as const,
          notes: notesFor(subject),
          canWrite: canWrite(member, subject.type),
        },
        ...withNotes.map(({ label, ...one }) => ({
          subject: one,
          label,
          relation: one.type,
          notes: notesFor(one),
          canWrite: canWrite(member, one.type),
        })),
      ],
    };
  });

const add = writes(WRITE_PERMISSIONS)
  .use(ofSubject)
  .route({ summary: 'Add a staff note to a record, optionally marked important' })
  .input(
    z.object({
      subject: NoteSubject,
      propertyId: Id,
      body: Body,
      important: z.boolean().default(false),
    }),
  )
  .output(Note)
  .handler(({ input, context: { tx, member } }) => {
    assertCanWrite(member, input.subject.type);

    return addNote(tx, member, input);
  });

const update = writes(WRITE_PERMISSIONS)
  .use(ofNote)
  .route({ summary: "Change a staff note's text or whether it is important" })
  .input(Within.extend({ id: Id, body: Body.optional(), important: z.boolean().optional() }))
  .output(Note)
  .handler(({ input: { id, propertyId: _property, ...change }, context: { tx, member } }) =>
    changeNote(tx, member, id, change),
  );

const remove = writes(WRITE_PERMISSIONS)
  .use(ofNote)
  .route({ summary: 'Delete a staff note' })
  .input(Within.extend({ id: Id }))
  .output(z.object({ id: z.string() }))
  .handler(({ input: { id }, context: { tx, member } }) => removeNote(tx, member, id));

export const noteProcedures = { forRecord, add, update, remove };
