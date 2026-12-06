import { useMutation, useQuery } from '@tanstack/react-query';
import { useAfterChange, useAfterSave } from '~/lib/mutate.ts';
import type { NoteSubject } from '~/lib/notes.ts';
import { orpc } from '~/orpc.ts';

/**
 * A record's notes kept in `propertyId` (a guest's in any), then its related records' notes that
 * the member may see.
 */
export const useNotes = (subject: NoteSubject, propertyId: string) =>
  useQuery(orpc.note.forRecord.queryOptions({ input: { subject, propertyId } }));

/**
 * Adds a note; the form shows the refusal itself. Like the other note changes it refetches every
 * PMS query: a note also shows in related panels (a group note in each room's) and marks its
 * bookings on the calendar and the front desk.
 */
export const useAddNote = (onDone: () => void) =>
  useMutation(orpc.note.add.mutationOptions(useAfterSave(onDone)));

/** Changes a note's text or importance; the form shows the refusal itself. */
export const useUpdateNote = (onDone: () => void) =>
  useMutation(orpc.note.update.mutationOptions(useAfterSave(onDone)));

/** Deletes a note, with a refusal as a toast: there is no form around the button. */
export const useRemoveNote = () => useMutation(orpc.note.remove.mutationOptions(useAfterChange()));
