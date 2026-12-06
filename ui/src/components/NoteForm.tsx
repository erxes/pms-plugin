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

/** A note's text and whether it is important: a new note on `subject`, or `note` changed. */
export const NoteForm = ({
  subject,
  note,
  done,
}: {
  subject: NoteSubject;
  note?: Note;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  const add = useAddNote(done);
  const update = useUpdateNote(done);
  const saving = note ? update : add;

  return (
    <PanelForm
      save={(form) => {
        // A second Ctrl+Enter while the first is saving would add the note twice.
        if (saving.isPending) return;

        const change = { body: text(form, 'body'), important: checked(form, 'important') };

        if (note) update.mutate({ id: note.id, ...change });
        else add.mutate({ subject, ...change });
      }}
      onCancel={done}
      pending={saving.isPending}
      error={saving.error}
      submit={note ? t('Save') : t('Add note')}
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
