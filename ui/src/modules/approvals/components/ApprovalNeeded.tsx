import { ORPCError } from '@orpc/client';
import { IconShieldCheck } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, toast } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowTextarea } from '~/components/Panel.tsx';
import type { Inputs } from '~/lib/api.ts';
import { useErrorText } from '~/lib/errors.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

/** The refused call, as a request for another member to approve. */
export type ApprovalAction = Inputs['approval']['request']['action'];

/** What the form last tried: the call and the reason it gave, if any. */
export type Attempt = { requestId: string; action: ApprovalAction; reason: string };

/** Keeps the call a gated form last sent, so a refusal above the limit can be asked for instead. */
export const useAttempt = () => {
  const [attempt, setAttempt] = useState<Attempt | null>(null);

  return {
    attempt,
    tried: (action: ApprovalAction, reason = '') =>
      setAttempt({ action, reason, requestId: crypto.randomUUID() }),
  };
};

const AskForm = ({
  attempt,
  propertyId,
  done,
}: {
  attempt: Attempt;
  propertyId: string;
  done: () => void;
}) => {
  const { t } = useTranslation('pms');
  const errorText = useErrorText();
  const [reason, setReason] = useState(attempt.reason);

  const sent = () => {
    toast({ title: t('approval-sent', 'Sent for approval') });
    done();
  };

  const ask = useMutation(orpc.approval.request.mutationOptions(useAfterSave(sent)));

  return (
    <>
      <RowTextarea
        name="approvalReason"
        label={t('Reason for approval')}
        icon={FIELD_ICONS.note}
        value={reason}
        onChange={(event) => setReason(event.target.value)}
        rows={2}
        error={ask.error ? errorText(ask.error) : undefined}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="self-start"
        disabled={reason.trim() === '' || ask.isPending}
        onClick={() =>
          ask.mutate({
            propertyId,
            requestId: attempt.requestId,
            reason: reason.trim(),
            action: attempt.action,
          })
        }
      >
        <IconShieldCheck />
        {t('Ask for approval')}
      </Button>
    </>
  );
};

/**
 * Under a refusal above the property's approval limit: sends what the member tried to another
 * member, who approves (and so does it) or rejects it. The refusal itself shows above it.
 */
export const ApprovalNeeded = ({
  error,
  attempt,
  propertyId,
  done,
}: {
  error: unknown;
  attempt: Attempt | null;
  propertyId: string;
  done: () => void;
}) => {
  if (!(error instanceof ORPCError) || error.code !== 'APPROVAL_REQUIRED' || !attempt) return null;

  return <AskForm attempt={attempt} propertyId={propertyId} done={done} />;
};
