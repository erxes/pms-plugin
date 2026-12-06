import { IconPlus } from '@tabler/icons-react';
import { Button, Skeleton } from 'erxes-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNotes } from '~/hooks/useNotes.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useProperty } from '~/lib/property.tsx';
import {
  arrangeNotes,
  type Note,
  type NoteGroup,
  type NoteSubject,
  relationLabel,
} from '~/lib/notes.ts';
import { NoteForm } from './NoteForm.tsx';
import { NoteItem } from './NoteItem.tsx';
import { ErrorText } from './Page.tsx';
import { DetailSection } from './Panel.tsx';

/** "Group notes · Choir": which related record a note belongs to. */
const useFromLabel = () => {
  const { t } = useTranslation('pms');

  return (group: NoteGroup) => `${t(relationLabel(group.relation))} · ${group.label}`;
};

/** A related record's other notes under its name. */
const RelatedNotes = ({ group, notes }: { group: NoteGroup; notes: Note[] }) => {
  const fromLabel = useFromLabel();

  return (
    <section className="flex min-w-0 flex-col gap-1 pt-1">
      <h4 className="truncate px-1 text-xs font-medium text-muted-foreground">
        {fromLabel(group)}
      </h4>
      {notes.map((note) => (
        <NoteItem key={note.id} note={note} canWrite={group.canWrite} />
      ))}
    </section>
  );
};

/**
 * Add note (or `label`), which opens the note form in its place until the note is saved or
 * cancelled; focus then goes back to the button.
 */
export const AddNote = ({
  subject,
  propertyId,
  label,
}: {
  subject: NoteSubject;
  propertyId: string;
  label?: string;
}) => {
  const { t } = useTranslation('pms');
  const [adding, setAdding] = useState(false);
  const refocus = useRef(false);

  if (adding) {
    return (
      <NoteForm
        subject={subject}
        propertyId={propertyId}
        done={() => {
          refocus.current = true;
          setAdding(false);
        }}
      />
    );
  }

  return (
    <Button
      ref={(button) => {
        if (!button || !refocus.current) return;

        refocus.current = false;
        button.focus();
      }}
      className="self-start"
      variant="ghost"
      size="sm"
      onClick={() => setAdding(true)}
    >
      <IconPlus />
      {label ?? t('Add note')}
    </Button>
  );
};

/**
 * Every important note first, the record's own then its related records' with where each
 * comes from; then the record's other notes, then each related record's under its name;
 * Add note last. The API sends a related group only when it has notes.
 */
const Groups = ({
  subject,
  propertyId,
  groups,
}: {
  subject: NoteSubject;
  propertyId: string;
  groups: NoteGroup[];
}) => {
  const { t } = useTranslation('pms');
  const fromLabel = useFromLabel();
  const { important, own, related } = arrangeNotes(groups);
  const ownGroup = groups.find((group) => group.relation === 'own');
  const empty = !important.length && !own.length && !related.length;

  return (
    <>
      {important.map(({ note, group }) => (
        <NoteItem
          key={note.id}
          note={note}
          canWrite={group.canWrite}
          from={group === ownGroup ? undefined : fromLabel(group)}
        />
      ))}
      {own.map((note) => (
        <NoteItem key={note.id} note={note} canWrite={ownGroup?.canWrite ?? false} />
      ))}
      {empty && <p className="px-1 text-sm text-muted-foreground">{t('No notes')}</p>}
      {related.map(({ group, notes }) => (
        <RelatedNotes
          key={`${group.subject.type}:${group.subject.id}`}
          group={group}
          notes={notes}
        />
      ))}
      {ownGroup?.canWrite && <AddNote subject={subject} propertyId={propertyId} />}
    </>
  );
};

const NotesOf = ({ subject, propertyId }: { subject: NoteSubject; propertyId: string }) => {
  const { t } = useTranslation('pms');
  const notes = useNotes(subject, propertyId);

  if (notes.data) {
    return <Groups subject={subject} propertyId={propertyId} groups={notes.data.groups} />;
  }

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
 * The staff notes of a record, first in its panel: its own and its reservation's, group's,
 * room's and guests' that the member may see, every important one first. A record of a property
 * reads them in its own property, as a link may open it from another one; a guest has none and
 * reads them in the selected property.
 */
export const RecordNotes = ({
  subject,
  propertyId,
}: {
  subject: NoteSubject;
  propertyId?: string;
}) => {
  const { t } = useTranslation('pms');
  const { property, error } = useProperty(!propertyId);
  const own = propertyId ?? property?.id;

  return (
    <section aria-label={t('Notes')}>
      <DetailSection title={t('Notes')} icon={FIELD_ICONS.note}>
        {own ? (
          <NotesOf subject={subject} propertyId={own} />
        ) : error ? (
          <ErrorText error={error} />
        ) : (
          <Skeleton className="mx-1 h-4 w-40" />
        )}
      </DetailSection>
    </section>
  );
};
