import { IconPlus } from '@tabler/icons-react';
import { Button, Skeleton } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNotes } from '~/hooks/useNotes.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { type NoteGroup, type NoteSubject, relationLabel, sortNotes } from '~/lib/notes.ts';
import { NoteForm } from './NoteForm.tsx';
import { NoteItem } from './NoteItem.tsx';
import { ErrorText } from './Page.tsx';
import { DetailSection } from './Panel.tsx';

/** A related record's notes under its name: "Group notes · Choir". */
const RelatedNotes = ({ group }: { group: NoteGroup }) => {
  const { t } = useTranslation('pms');

  return (
    <section className="flex min-w-0 flex-col gap-1 pt-1">
      <h4 className="truncate px-1 text-xs font-medium text-muted-foreground">
        {t(relationLabel(group.relation))} · {group.label}
      </h4>
      {sortNotes(group.notes).map((note) => (
        <NoteItem key={note.id} note={note} canWrite={group.canWrite} />
      ))}
    </section>
  );
};

/** Add note, which opens the note form in its place until the note is saved or cancelled. */
export const AddNote = ({ subject }: { subject: NoteSubject }) => {
  const { t } = useTranslation('pms');
  const [adding, setAdding] = useState(false);

  if (adding) return <NoteForm subject={subject} done={() => setAdding(false)} />;

  return (
    <Button className="self-start" variant="ghost" size="sm" onClick={() => setAdding(true)}>
      <IconPlus />
      {t('Add note')}
    </Button>
  );
};

/**
 * The record's own notes and Add note, then each related record's notes. The API sends a
 * related group only when it has notes, so none shows an empty heading.
 */
const Groups = ({ subject, groups }: { subject: NoteSubject; groups: NoteGroup[] }) => {
  const { t } = useTranslation('pms');
  const own = groups.find((group) => group.relation === 'own');
  const related = groups.filter((group) => group !== own);
  const ownNotes = sortNotes(own?.notes ?? []);

  return (
    <>
      {ownNotes.map((note) => (
        <NoteItem key={note.id} note={note} canWrite={own?.canWrite ?? false} />
      ))}
      {!ownNotes.length && !related.length && (
        <p className="px-1 text-sm text-muted-foreground">{t('No notes')}</p>
      )}
      {own?.canWrite && <AddNote subject={subject} />}
      {related.map((group) => (
        <RelatedNotes key={`${group.subject.type}:${group.subject.id}`} group={group} />
      ))}
    </>
  );
};

const NotesOf = ({ subject }: { subject: NoteSubject }) => {
  const { t } = useTranslation('pms');
  const notes = useNotes(subject);

  if (notes.data) return <Groups subject={subject} groups={notes.data.groups} />;

  if (notes.error) {
    return (
      <div className="flex flex-wrap items-center gap-1">
        <ErrorText error={notes.error} />
        <Button
          variant="secondary"
          size="sm"
          disabled={notes.isFetching}
          onClick={() => void notes.refetch()}
        >
          {t('Retry')}
        </Button>
      </div>
    );
  }

  return <Skeleton className="mx-1 h-4 w-40" />;
};

/**
 * The staff notes of a record, first in its panel: its own, then its reservation's, group's,
 * room's and guests' that the member may see, important first.
 */
export const RecordNotes = ({ subject }: { subject: NoteSubject }) => {
  const { t } = useTranslation('pms');

  return (
    <DetailSection title={t('Notes')} icon={FIELD_ICONS.note}>
      <NotesOf subject={subject} />
    </DetailSection>
  );
};
