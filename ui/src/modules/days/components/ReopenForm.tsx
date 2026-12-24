import { useMutation } from '@tanstack/react-query';
import { Button, Textarea, toast } from 'erxes-ui';
import { type SyntheticEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Section } from '~/components/Section.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

/** Asks another member to approve reopening the closed day; it reopens once they do. */
export const ReopenForm = ({
  propertyId,
  closeId,
  onDone,
}: {
  propertyId: string;
  closeId: string;
  onDone: () => void;
}) => {
  const { t } = useTranslation('pms');
  const id = useId();
  const [reason, setReason] = useState('');

  const ask = useMutation(
    orpc.approval.request.mutationOptions(
      useAfterChange(() => {
        onDone();
        toast({ title: t('approval-sent', 'Sent for approval') });
      }),
    ),
  );

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    ask.mutate({
      propertyId,
      requestId: crypto.randomUUID(),
      reason: reason.trim(),
      action: { type: 'day.reopen', closeId },
    });
  };

  return (
    <Section title={t('Reopen')}>
      <form className="flex flex-col gap-2 px-4 py-3" onSubmit={submit}>
        <label htmlFor={id} className="text-sm font-medium">
          {t('audit-reopen-reason', 'Why reopen the day?')}
        </label>
        <Textarea
          id={id}
          rows={2}
          required
          value={reason}
          onChange={(event) => setReason(event.target.value)}
          className="field-sizing-content max-h-48 resize-none"
        />
        <p className="text-sm text-muted-foreground">
          {t(
            'audit-reopen-approval',
            'Another member approves it in Approvals; then the day reopens.',
          )}
        </p>
        <div className="flex gap-2">
          <Button type="submit" size="sm" disabled={!reason.trim() || ask.isPending}>
            {t('Ask for approval')}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={onDone}>
            {t('dismiss', 'Never mind')}
          </Button>
        </div>
      </form>
    </Section>
  );
};
