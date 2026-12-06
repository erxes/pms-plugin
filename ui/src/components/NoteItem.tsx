import { IconPencil, IconTrash } from '@tabler/icons-react';
import { Badge, Button, cn, useConfirm, useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useRemoveNote } from '~/hooks/useNotes.ts';
import { useConfirmLabels } from '~/lib/confirm.ts';
import type { Note } from '~/lib/notes.ts';
import { MemberName } from './MemberField.tsx';
import { NoteForm } from './NoteForm.tsx';

/** Edit and Delete beside a note, for a member who may write its record's notes. */
const NoteButtons = ({ note, onEdit }: { note: Note; onEdit: () => void }) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const remove = useRemoveNote();

  return (
    <span className="-my-1 flex shrink-0">
      <Button variant="ghost" size="icon" aria-label={t('Edit note')} onClick={onEdit}>
        <IconPencil />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('Delete note')}
        disabled={remove.isPending}
        onClick={() =>
          void confirm({
            message: t('delete-note', 'Delete this note?'),
            options: confirmLabels,
          }).then(() => remove.mutate({ id: note.id }))
        }
      >
        <IconTrash />
      </Button>
    </span>
  );
};

/** One note: its text as typed, whether it is important, who wrote it and when. */
export const NoteItem = ({ note, canWrite }: { note: Note; canWrite: boolean }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const [editing, setEditing] = useState(false);

  if (editing) {
    return <NoteForm subject={note.subject} note={note} done={() => setEditing(false)} />;
  }

  return (
    <article
      className={cn(
        'flex min-w-0 flex-col gap-1 rounded-xs px-2 py-1.5 text-sm',
        note.important && 'border-s-2 border-warning bg-warning/10',
      )}
    >
      <div className="flex min-w-0 items-start gap-2">
        <p className="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere">{note.body}</p>
        {canWrite && <NoteButtons note={note} onEdit={() => setEditing(true)} />}
      </div>
      <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        {note.important && <Badge variant="warning">{t('Important')}</Badge>}
        {note.createdBy && <MemberName id={note.createdBy} plain />}
        <time dateTime={note.createdAt.toISOString()}>{format.dateTime(note.createdAt)}</time>
      </p>
    </article>
  );
};
