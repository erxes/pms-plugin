import { useMutation, useQuery } from '@tanstack/react-query';
import { useAfterChange, useAfterSave } from '~/lib/mutate.ts';
import type { NoteSubject } from '~/lib/notes.ts';
import { orpc } from '~/orpc.ts';

/** A record's notes, then its related records' notes that the member may see. */
export const useNotes = (subject: NoteSubject) =>
  useQuery(orpc.note.forRecord.queryOptions({ input: { subject } }));

/*
 * A note shows in its record's panel and, as related, in other panels (a group note in each
 * room's), and marks its bookings on the calendar and the front desk, so a change refetches all.
 */

/** Adds a note; the form shows the refusal itself. */
export const useAddNote = (onDone: () => void) =>
  useMutation(orpc.note.add.mutationOptions(useAfterSave(onDone)));

/** Changes a note's text or importance; the form shows the refusal itself. */
export const useUpdateNote = (onDone: () => void) =>
  useMutation(orpc.note.update.mutationOptions(useAfterSave(onDone)));

/** Deletes a note, with a refusal as a toast: there is no form around the button. */
export const useRemoveNote = () => useMutation(orpc.note.remove.mutationOptions(useAfterChange()));
