import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useErrorText } from '~/lib/errors.ts';
import type { NoteSubject } from '~/lib/notes.ts';
import { orpc } from '~/orpc.ts';

/** A record's notes, then its related records' notes that the member may see. */
export const useNotes = (subject: NoteSubject) =>
  useQuery(orpc.note.forRecord.queryOptions({ input: { subject } }));

/**
 * Refetches every list of notes: a note shows in its record's panel and, as related, in
 * other panels (a group note in each room's), and any of them may be open.
 */
const useNotesChanged = (onDone?: () => void) => {
  const queryClient = useQueryClient();

  return {
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: orpc.note.key() });
      onDone?.();
    },
  };
};

/** Adds a note; the form shows the refusal itself. */
export const useAddNote = (onDone: () => void) =>
  useMutation(orpc.note.add.mutationOptions(useNotesChanged(onDone)));

/** Changes a note's text or importance; the form shows the refusal itself. */
export const useUpdateNote = (onDone: () => void) =>
  useMutation(orpc.note.update.mutationOptions(useNotesChanged(onDone)));

/** Deletes a note, with a refusal as a toast: there is no form around the button. */
export const useRemoveNote = () => {
  const errorText = useErrorText();

  return useMutation(
    orpc.note.remove.mutationOptions({
      ...useNotesChanged(),
      onError: (error) => {
        toast({ variant: 'destructive', title: errorText(error) });
      },
    }),
  );
};
