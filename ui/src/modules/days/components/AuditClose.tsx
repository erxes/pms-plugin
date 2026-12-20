import { IconLock, IconLockOpen } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Textarea, toast, useConfirm, useFormat } from 'erxes-ui';
import { type SyntheticEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DateTimeText } from '~/components/Cells.tsx';
import { Group } from '~/components/Figures.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { useCheckText } from '@/days/hooks/useAuditText.ts';
import type { Audit } from '@/days/types.ts';

type Close = NonNullable<Audit['close']>;

/** Asks another member to approve reopening the day; it reopens once they do. */
const ReopenForm = ({ propertyId, close }: { propertyId: string; close: Close }) => {
  const { t } = useTranslation('pms');
  const id = useId();
  const [reason, setReason] = useState('');
  const [editing, setEditing] = useState(false);

  const ask = useMutation(
    orpc.approval.request.mutationOptions(
      useAfterChange(() => {
        setEditing(false);
        toast({ title: t('approval-sent', 'Sent for approval') });
      }),
    ),
  );

  if (!editing) {
    return (
      <Button variant="outline" onClick={() => setEditing(true)}>
        <IconLockOpen aria-hidden />
        {t('Reopen')}
      </Button>
    );
  }

  const submit = (event: SyntheticEvent<HTMLFormElement>) => {
    event.preventDefault();
    ask.mutate({
      propertyId,
      requestId: crypto.randomUUID(),
      reason: reason.trim(),
      action: { type: 'day.reopen', closeId: close.id },
    });
  };

  return (
    <form className="flex w-full flex-col gap-2" onSubmit={submit}>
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
        <Button type="submit" disabled={!reason.trim() || ask.isPending}>
          {t('Ask for approval')}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
          {t('dismiss', 'Never mind')}
        </Button>
      </div>
    </form>
  );
};

const ReopenAsked = ({ asked }: { asked: NonNullable<Audit['reopenAsked']> }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="text-sm text-muted-foreground">
      {t('audit-reopen-asked', 'Reopen waits for approval:')} <MemberName id={asked.requestedBy} />
      {' · '}
      {asked.reason}
    </div>
  );
};

/** Why the day cannot close now, or null when it can. */
const useBlocker = (audit: Audit) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const checkText = useCheckText();
  const failing = audit.checks.filter((check) => check.blocks && check.count > 0);

  if (audit.day > audit.lastClosable) return t('audit-not-ended', 'The day has not ended yet.');

  if (audit.day !== audit.nextDay) {
    return t('audit-out-of-turn', 'Close {{day}} first.', {
      day: format.date(`${audit.nextDay}T00:00:00`),
    });
  }

  if (failing.length === 0) return null;

  return t('audit-blocked', 'Clear the mandatory checks first: {{checks}}.', {
    checks: failing.map((check) => checkText(check.kind).title).join(', '),
  });
};

const RunAudit = ({ propertyId, audit }: { propertyId: string; audit: Audit }) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const format = useFormat();
  const close = useMutation(orpc.day.close.mutationOptions(useAfterChange()));
  const blocker = useBlocker(audit);
  const day = format.date(`${audit.day}T00:00:00`);

  const message =
    audit.exceptions.length > 0
      ? t(
          'audit-confirm-exceptions',
          'Close {{day}} with {{count}} exceptions? They are kept with the close; its charges lock and its figures are kept as they stand.',
          { day, count: audit.exceptions.length },
        )
      : t(
          'audit-confirm',
          'Close {{day}}? Its charges lock and its figures are kept as they stand.',
          { day },
        );

  const run = () =>
    void confirm({ message, options: confirmLabels }).then(() =>
      close.mutate({
        propertyId,
        day: audit.day,
        acknowledged: audit.exceptions.map((exception) => exception.kind),
      }),
    );

  return (
    <div className="flex flex-col items-start gap-2">
      <Button disabled={blocker !== null || close.isPending} onClick={run}>
        <IconLock aria-hidden />
        {t('Run night audit')}
      </Button>
      {blocker && <p className="text-sm text-muted-foreground">{blocker}</p>}
    </div>
  );
};

/** Who closed the day, or that it closed on its own, and when it did. */
const ClosedBy = ({ propertyId, close }: { propertyId: string; close: Close }) => {
  const { t } = useTranslation('pms');

  return (
    <div className="text-sm">
      {close.closedBy ? (
        <MemberName id={close.closedBy} />
      ) : (
        t('audit-closed-automatically', 'Closed on its own')
      )}
      {' · '}
      <DateTimeText value={close.createdAt} propertyId={propertyId} />
    </div>
  );
};

/** The open day's hint, or why a locked day has no close of its own. */
const Status = ({ propertyId, audit }: { propertyId: string; audit: Audit }) => {
  const { t } = useTranslation('pms');

  if (audit.close) return <ClosedBy propertyId={propertyId} close={audit.close} />;

  return (
    <p className="text-sm text-muted-foreground">
      {audit.locked
        ? t(
            'audit-locked-before-first',
            'Days before the first night audit locked with it, so this day has no audit of its own.',
          )
        : t(
            'audit-open-hint',
            'Run the night audit once the mandatory checks are clear. A day nobody closes closes on its own at {{time}} when its checks pass, unless it was reopened.',
            { time: audit.dayClosesAt },
          )}
    </p>
  );
};

/** Whether the day is closed and by whom, with the action that changes it. */
export const AuditClose = ({ propertyId, audit }: { propertyId: string; audit: Audit }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { close, reopenAsked } = audit;
  const latest = close !== null && close.day === audit.closedThrough;

  return (
    <Group
      title={audit.locked ? t('Day closed') : t('Day open')}
      icon={audit.locked ? IconLock : IconLockOpen}
    >
      <div className="flex flex-col gap-3 p-4">
        <Status propertyId={propertyId} audit={audit} />
        {reopenAsked && <ReopenAsked asked={reopenAsked} />}
        {close
          ? latest &&
            !reopenAsked &&
            can('pms.day.reopen') && <ReopenForm propertyId={propertyId} close={close} />
          : !audit.locked && <RunAudit propertyId={propertyId} audit={audit} />}
      </div>
    </Group>
  );
};
