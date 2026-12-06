import { IconPencil, IconTrash } from '@tabler/icons-react';
import { Badge, Button, cn, useConfirm, useFormat } from 'erxes-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useRemoveNote } from '~/hooks/useNotes.ts';
import { useConfirmLabels } from '~/lib/confirm.ts';
import type { Note } from '~/lib/notes.ts';
import { MemberName } from './MemberField.tsx';
import { NoteForm } from './NoteForm.tsx';

/** Edit and Delete beside a note, for a member who may write its record's notes. */
const NoteButtons = ({
  note,
  onEdit,
  editRef,
}: {
  note: Note;
  onEdit: () => void;
  editRef: (button: HTMLButtonElement | null) => void;
}) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const remove = useRemoveNote();

  return (
    <span className="-my-1 flex shrink-0">
      <Button
        ref={editRef}
        variant="ghost"
        size="icon"
        aria-label={t('Edit note')}
        onClick={onEdit}
      >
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

/** When the note was written, and when it was last changed if it was. */
const Written = ({ note }: { note: Note }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const edited = note.updatedAt.getTime() !== note.createdAt.getTime();

  return (
    <>
      <time dateTime={note.createdAt.toISOString()}>{format.dateTime(note.createdAt)}</time>
      {edited && (
        <time dateTime={note.updatedAt.toISOString()}>
          · {t('note-edited', 'edited {{time}}', { time: format.dateTime(note.updatedAt) })}
        </time>
      )}
    </>
  );
};

/**
 * One note: its text as typed, whether it is important, who wrote it and when, and `from`,
 * the related record it belongs to ("Group notes · Choir") when it is not the record's own.
 */
export const NoteItem = ({
  note,
  canWrite,
  from,
}: {
  note: Note;
  canWrite: boolean;
  from?: string;
}) => {
  const { t } = useTranslation('pms');
  const [editing, setEditing] = useState(false);
  // Once the form closes, focus goes back to the Edit button it was opened from.
  const refocus = useRef(false);

  if (editing) {
    return (
      <NoteForm
        subject={note.subject}
        note={note}
        done={() => {
          refocus.current = true;
          setEditing(false);
        }}
      />
    );
  }

  return (
    <article
      className={cn(
        'flex min-w-0 flex-col gap-1 rounded-xs px-2 py-1.5 text-sm',
        note.important && 'border-s-2 border-warning bg-warning/10',
      )}
    >
      {from && <p className="truncate text-xs font-medium text-muted-foreground">{from}</p>}
      <div className="flex min-w-0 items-start gap-2">
        <p className="min-w-0 flex-1 whitespace-pre-wrap wrap-anywhere">{note.body}</p>
        {canWrite && (
          <NoteButtons
            note={note}
            onEdit={() => setEditing(true)}
            editRef={(button) => {
              if (!button || !refocus.current) return;

              refocus.current = false;
              button.focus();
            }}
          />
        )}
      </div>
      <p className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
        {note.important && <Badge variant="warning">{t('Important')}</Badge>}
        {note.createdBy && <MemberName id={note.createdBy} plain />}
        <Written note={note} />
      </p>
    </article>
  );
};
