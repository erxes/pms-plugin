import { IconLock, IconLockOpen } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Textarea, useConfirm, useFormat } from 'erxes-ui';
import { type SyntheticEvent, useId, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { DateTimeText } from '~/components/Cells.tsx';
import { Group } from '~/components/Figures.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { useAccess } from '~/lib/access.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { addDays } from '@pms/api/dates';
import type { Audit } from '@/days/types.ts';

const ReopenForm = ({ propertyId, day }: { propertyId: string; day: string }) => {
  const { t } = useTranslation('pms');
  const id = useId();
  const [reason, setReason] = useState('');
  const [editing, setEditing] = useState(false);

  const reopen = useMutation(
    orpc.day.reopen.mutationOptions(useAfterChange(() => setEditing(false))),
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
    reopen.mutate({ propertyId, day, reason: reason.trim() });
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
      <div className="flex gap-2">
        <Button type="submit" disabled={!reason.trim() || reopen.isPending}>
          {t('Reopen')}
        </Button>
        <Button type="button" variant="ghost" onClick={() => setEditing(false)}>
          {t('dismiss', 'Never mind')}
        </Button>
      </div>
    </form>
  );
};

const RunAudit = ({ propertyId, audit }: { propertyId: string; audit: Audit }) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const format = useFormat();
  const dayText = (day: string) => format.date(`${day}T00:00:00`);
  const close = useMutation(orpc.day.close.mutationOptions(useAfterChange()));
  const next = audit.closedThrough ? addDays(audit.closedThrough, 1) : addDays(audit.today, -1);
  const blocked = audit.checks.some((check) => check.blocks && check.count > 0);
  const ended = audit.day < audit.today;
  const inTurn = audit.day === next;

  const reason = !ended
    ? t('audit-not-ended', 'The day has not ended yet.')
    : !inTurn
      ? t('audit-out-of-turn', 'Close {{day}} first.', { day: dayText(next) })
      : blocked
        ? t('audit-blocked', 'Close the open cash shifts first.')
        : null;

  const run = () =>
    void confirm({
      message: t(
        'audit-confirm',
        'Close {{day}}? Its charges lock and its figures are kept as they stand.',
        { day: dayText(audit.day) },
      ),
      options: confirmLabels,
    }).then(() => close.mutate({ propertyId, day: audit.day }));

  return (
    <div className="flex flex-col items-start gap-2">
      <Button disabled={reason !== null || close.isPending} onClick={run}>
        <IconLock aria-hidden />
        {t('Run night audit')}
      </Button>
      {reason && <p className="text-sm text-muted-foreground">{reason}</p>}
    </div>
  );
};

/** Whether the day is closed and by whom, with the action that changes it. */
export const AuditClose = ({ propertyId, audit }: { propertyId: string; audit: Audit }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { close } = audit;
  const latest = close !== null && close.day === audit.closedThrough;

  return (
    <Group title={close ? t('Day closed') : t('Day open')} icon={close ? IconLock : IconLockOpen}>
      <div className="flex flex-col gap-3 p-4">
        {close ? (
          <p className="text-sm">
            {close.closedBy ? (
              <MemberName id={close.closedBy} />
            ) : (
              t('audit-closed-automatically', 'Closed on its own at {{time}}', {
                time: audit.dayClosesAt,
              })
            )}
            {' · '}
            <DateTimeText value={close.createdAt} propertyId={propertyId} />
          </p>
        ) : (
          <p className="text-sm text-muted-foreground">
            {t(
              'audit-open-hint',
              'Run the night audit once the checks are clear. A day nobody closes closes on its own at {{time}}, unless it was reopened.',
              { time: audit.dayClosesAt },
            )}
          </p>
        )}
        {close ? (
          latest && can('pms.day.reopen') && <ReopenForm propertyId={propertyId} day={close.day} />
        ) : (
          <RunAudit propertyId={propertyId} audit={audit} />
        )}
      </div>
    </Group>
  );
};
