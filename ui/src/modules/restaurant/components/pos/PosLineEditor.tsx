import { Button, Input } from 'erxes-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { CheckEdits } from '@/restaurant/hooks/useCheckLines.ts';
import type { CheckLine } from '@/restaurant/types.ts';
import { toggleNote } from '@/restaurant/utils/checkLines.ts';

const NOTE_MAX = 200;

/** Taps that write the notes a kitchen hears most; each one saves at once. */
const QuickNotes = ({
  note,
  quickNotes,
  onChange,
}: {
  note: string;
  quickNotes: string[];
  onChange: (note: string) => void;
}) => {
  const { t } = useTranslation('pms');

  if (!quickNotes.length) return null;

  return (
    <fieldset className="flex flex-wrap gap-1.5">
      <legend className="sr-only">{t('Quick notes')}</legend>
      {quickNotes.map((quick) => (
        <button
          key={quick}
          type="button"
          aria-pressed={note.split(', ').includes(quick)}
          className="rounded-md border px-2 py-0.5 text-sm hover:bg-accent aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary-text"
          onClick={() => onChange(toggleNote(note, quick))}
        >
          {quick}
        </button>
      ))}
    </fieldset>
  );
};

/** A line not sent yet: its note for the kitchen, saved when the waiter moves on. */
const NoteEditor = ({
  line,
  quickNotes,
  edits,
}: {
  line: CheckLine;
  quickNotes: string[];
  edits: CheckEdits;
}) => {
  const { t } = useTranslation('pms');
  const [note, setNote] = useState(line.note);
  // What was last sent: Enter then the blur that follows save once. A refusal forgets it, so the
  // same note can be sent again.
  const saved = useRef(line.note);

  const save = (next: string) => {
    setNote(next);

    const trimmed = next.trim();

    if (trimmed === saved.current) return;

    const before = saved.current;

    saved.current = trimmed;
    edits.setNote(line.id, trimmed, () => {
      saved.current = before;
    });
  };

  return (
    <div className="flex flex-col gap-2">
      <QuickNotes note={note} quickNotes={quickNotes} onChange={save} />
      <Input
        aria-label={t('Note for the kitchen')}
        placeholder={t('Such as no onion')}
        maxLength={NOTE_MAX}
        value={note}
        onChange={(event) => setNote(event.target.value)}
        onBlur={() => save(note)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') save(note);
        }}
      />
    </div>
  );
};

/** A line the kitchen has: it no longer changes, and comes off only with a reason. */
const SentEditor = ({ line, edits }: { line: CheckLine; edits: CheckEdits }) => {
  const { t } = useTranslation('pms');
  const [reason, setReason] = useState('');

  return (
    <form
      className="flex flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        edits.remove(line.id, reason.trim());
      }}
    >
      <p className="text-xs text-muted-foreground">
        {t(
          'line-sent-hint',
          'It went to the kitchen, so it no longer changes. Take it off only with a reason.',
        )}
      </p>
      <div className="flex gap-2">
        <Input
          aria-label={t('Reason')}
          placeholder={t('Such as sent back or spilled')}
          maxLength={NOTE_MAX}
          required
          value={reason}
          onChange={(event) => setReason(event.target.value)}
        />
        <Button type="submit" variant="destructive" disabled={!reason.trim()}>
          {t('Take it off the check')}
        </Button>
      </div>
    </form>
  );
};

/** The row under a tapped line: its note while it is new, its removal once sent. */
export const PosLineEditor = ({
  line,
  quickNotes,
  edits,
}: {
  line: CheckLine;
  quickNotes: string[];
  edits: CheckEdits;
}) => (
  <div className="rounded-md bg-muted/40 p-2">
    {line.status === 'new' ? (
      <NoteEditor line={line} quickNotes={quickNotes} edits={edits} />
    ) : (
      <SentEditor line={line} edits={edits} />
    )}
  </div>
);
