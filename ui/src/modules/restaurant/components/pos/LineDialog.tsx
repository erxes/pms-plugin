import { IconMinus, IconPlus, IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Dialog, Input, Textarea } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { CheckLine } from '@/restaurant/types.ts';

const MAX_QUANTITY = 999;
const NOTE_SEPARATOR = ', ';

/** The quick notes in the note, as the waiter tapped them. */
const toggleNote = (note: string, quick: string) => {
  const parts = note
    .split(NOTE_SEPARATOR)
    .map((part) => part.trim())
    .filter(Boolean);

  return (parts.includes(quick) ? parts.filter((part) => part !== quick) : [...parts, quick]).join(
    NOTE_SEPARATOR,
  );
};

const Stepper = ({ value, onChange }: { value: number; onChange: (next: number) => void }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="flex items-center gap-3">
      <span className="flex-1 text-sm font-medium">{t('Quantity')}</span>
      <Button
        variant="outline"
        size="icon"
        aria-label={t('One less')}
        disabled={value <= 1}
        onClick={() => onChange(value - 1)}
      >
        <IconMinus />
      </Button>
      <span className="w-8 text-center font-semibold tabular-nums" aria-live="polite">
        {value}
      </span>
      <Button
        variant="outline"
        size="icon"
        aria-label={t('One more')}
        disabled={value >= MAX_QUANTITY}
        onClick={() => onChange(value + 1)}
      >
        <IconPlus />
      </Button>
    </div>
  );
};

const QuickNotes = ({
  notes,
  note,
  onChange,
}: {
  notes: string[];
  note: string;
  onChange: (next: string) => void;
}) => {
  const { t } = useTranslation('pms');

  if (!notes.length) return null;

  const on = new Set(note.split(NOTE_SEPARATOR).map((part) => part.trim()));

  return (
    <fieldset className="flex flex-wrap gap-1">
      <legend className="sr-only">{t('Quick notes')}</legend>
      {notes.map((quick) => (
        <button
          key={quick}
          type="button"
          aria-pressed={on.has(quick)}
          className="rounded-md border px-2 py-0.5 text-sm hover:bg-accent aria-pressed:border-primary aria-pressed:bg-primary/10 aria-pressed:text-primary-text"
          onClick={() => onChange(toggleNote(note, quick))}
        >
          {quick}
        </button>
      ))}
    </fieldset>
  );
};

/** A line not sent yet: how many, and a note for the kitchen. */
const NewLine = ({
  line,
  quickNotes,
  onClose,
}: {
  line: CheckLine;
  quickNotes: string[];
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const [quantity, setQuantity] = useState(line.quantity);
  const [note, setNote] = useState(line.note);
  const after = useAfterChange(onClose);
  const update = useMutation(orpc.check.updateLine.mutationOptions(after));
  const remove = useMutation(orpc.check.removeLine.mutationOptions(after));
  const busy = update.isPending || remove.isPending;

  return (
    <>
      <Stepper value={quantity} onChange={setQuantity} />
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t('Note for the kitchen')}
        <Textarea
          value={note}
          maxLength={200}
          rows={2}
          placeholder={t('Such as no onion')}
          onChange={(event) => setNote(event.target.value)}
        />
      </label>
      <QuickNotes notes={quickNotes} note={note} onChange={setNote} />
      <ErrorText error={update.error ?? remove.error} />
      <Dialog.Footer>
        <Button
          variant="destructive"
          disabled={busy}
          onClick={() => remove.mutate({ id: line.id })}
        >
          <IconTrash />
          {t('Remove')}
        </Button>
        <Button disabled={busy} onClick={() => update.mutate({ id: line.id, quantity, note })}>
          {t('Save')}
        </Button>
      </Dialog.Footer>
    </>
  );
};

/** A line the kitchen has: it comes off with a reason, kept on record. */
const SentLine = ({ line, onClose }: { line: CheckLine; onClose: () => void }) => {
  const { t } = useTranslation('pms');
  const [reason, setReason] = useState('');
  const remove = useMutation(orpc.check.removeLine.mutationOptions(useAfterChange(onClose)));

  return (
    <>
      <p className="text-sm text-muted-foreground">
        {t(
          'line-sent-hint',
          'It went to the kitchen, so it no longer changes. Take it off only with a reason.',
        )}
      </p>
      {line.note && <p className="text-sm italic">{line.note}</p>}
      <label className="flex flex-col gap-1.5 text-sm font-medium">
        {t('Reason')}
        <Input
          value={reason}
          maxLength={200}
          placeholder={t('Such as sent back or spilled')}
          onChange={(event) => setReason(event.target.value)}
        />
      </label>
      <ErrorText error={remove.error} />
      <Dialog.Footer>
        <Button
          variant="destructive"
          disabled={!reason.trim() || remove.isPending}
          onClick={() => remove.mutate({ id: line.id, reason })}
        >
          <IconTrash />
          {t('Take it off the check')}
        </Button>
      </Dialog.Footer>
    </>
  );
};

/** A check line at a tap: change it while it is new, take it off with a reason once sent. */
export const LineDialog = ({
  line,
  currency,
  quickNotes,
  onClose,
}: {
  line: CheckLine | undefined;
  currency: string;
  quickNotes: string[];
  onClose: () => void;
}) => (
  <Dialog open={Boolean(line)} onOpenChange={(open) => !open && onClose()}>
    <Dialog.Content className="sm:max-w-md">
      {line && (
        <div className="flex flex-col gap-4">
          <Dialog.Header>
            <Dialog.Title>{line.name}</Dialog.Title>
            <Dialog.Description>
              <Money amount={line.unitPrice} currency={currency} />
            </Dialog.Description>
          </Dialog.Header>
          {line.status === 'new' ? (
            <NewLine key={line.id} line={line} quickNotes={quickNotes} onClose={onClose} />
          ) : (
            <SentLine key={line.id} line={line} onClose={onClose} />
          )}
        </div>
      )}
    </Dialog.Content>
  </Dialog>
);
