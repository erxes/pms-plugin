import { NOTE_MAX } from '@pms/api/note-limits';
import type { KeyboardEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { useAddNote, useUpdateNote } from '~/hooks/useNotes.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { checked, text } from '~/lib/form.ts';
import type { Note, NoteSubject } from '~/lib/notes.ts';
import { PanelForm, RowSwitch, RowTextarea } from './Panel.tsx';

/** Ctrl+Enter, or Cmd+Enter on a Mac, saves; Enter alone starts a new line. */
const saveOnModEnter = (event: KeyboardEvent<HTMLTextAreaElement>) => {
  if (event.key !== 'Enter' || !(event.ctrlKey || event.metaKey)) return;

  event.preventDefault();
  event.currentTarget.form?.requestSubmit();
};

/** What a note form saves: a new note on `subject` in `propertyId`, or `note` changed. */
type Saving = { subject: NoteSubject; propertyId: string; note?: never } | { note: Note };

/** A note's text and whether it is important. */
export const NoteForm = ({ done, ...saving }: Saving & { done: () => void }) => {
  const { note } = saving;
  const { t } = useTranslation('pms');
  const add = useAddNote(done);
  const update = useUpdateNote(done);
  const pending = note ? update : add;

  return (
    <PanelForm
      save={(form) => {
        const change = { body: text(form, 'body'), important: checked(form, 'important') };

        if (saving.note) return update.mutateAsync({ id: saving.note.id, ...change });

        return add.mutateAsync({
          subject: saving.subject,
          propertyId: saving.propertyId,
          ...change,
        });
      }}
      onCancel={done}
      pending={pending.isPending}
      error={pending.error}
      submit={note ? undefined : t('Add note')}
    >
      <RowTextarea
        label={t('Note')}
        icon={FIELD_ICONS.note}
        name="body"
        required
        maxLength={NOTE_MAX}
        defaultValue={note?.body}
        hint={t('note-save-keys', 'Ctrl+Enter, or ⌘Enter on a Mac, saves.')}
        onKeyDown={saveOnModEnter}
      />
      <RowSwitch
        label={t('Important')}
        icon={FIELD_ICONS.priority}
        name="important"
        defaultChecked={note?.important}
      />
    </PanelForm>
  );
};
