import {
  IconAlertTriangle,
  IconCheck,
  IconEye,
  IconPlayerPlay,
  IconRotate,
  IconUserPlus,
  IconX,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { TRecordSlotProps } from 'erxes-ui';
import { useConfirm, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DateTimeText, RowButton, YesNo } from '~/components/Cells.tsx';
import { ActionsMenu, WithActions } from '~/components/Actions.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import type { DetailAction } from '~/components/Actions.tsx';
import { DetailRow, DetailSection, Loaded, PanelTitle } from '~/components/Panel.tsx';
import { StatusBadge } from '~/components/StatusBadge.tsx';
import { useAccess } from '~/lib/access.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useLabel } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { RECORDS } from '~/lib/records.ts';
import { MemberName } from '~/components/MemberField.tsx';
import { orpc } from '~/orpc.ts';
import { AssignForm, CompleteForm, InspectForm, IssueForm, ReopenForm } from './TaskForms.tsx';
import type { TaskRecord } from '@/housekeeping/types/task.ts';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { isActive } from '@/housekeeping/utils/taskState.ts';

const useOne = (id: string) => useQuery(orpc.housekeeping.get.queryOptions({ input: { id } }));

export const TaskTitle = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();
  const task = useOne(contentId);

  return (
    <PanelTitle loading={task.isPending} error={task.error} status={task.data?.status}>
      {task.data &&
        `${t('Room {{number}}', { number: task.data.roomNumber })} · ${valueName(task.data.type)}`}
    </PanelTitle>
  );
};

export const TaskActions = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const after = useAfterChange();
  const start = useMutation(orpc.housekeeping.start.mutationOptions(after));
  const cancel = useMutation(orpc.housekeeping.cancel.mutationOptions(after));
  const task = useOne(contentId);

  if (!task.data) return null;

  const active = isActive(task.data);

  return (
    <ActionsMenu
      label={t('Task actions')}
      actions={[
        {
          label: t('Start'),
          icon: IconPlayerPlay,
          hidden: task.data.status !== 'open' || !can('pms.housekeeping.work'),
          onClick: () => start.mutate({ id: contentId }),
        },
        {
          label: t('Cancel task'),
          icon: IconX,
          destructive: true,
          hidden: !active || !can('pms.housekeeping.manage'),
          onClick: () =>
            void confirm({ message: t('Cancel this task?'), options: confirmLabels }).then(() =>
              cancel.mutate({ id: contentId }),
            ),
        },
      ]}
    />
  );
};

const useDetailActions = (task: TaskRecord): DetailAction[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const active = isActive(task);
  const work = active && can('pms.housekeeping.work');
  const inspect = can('pms.housekeeping.inspect');

  return [
    {
      key: 'assign',
      label: t('Assign'),
      icon: IconUserPlus,
      hidden: !active || !can('pms.housekeeping.manage'),
      form: (done) => <AssignForm task={task} done={done} />,
    },
    {
      key: 'complete',
      label: t('Complete'),
      icon: IconCheck,
      hidden: !work,
      form: (done) => <CompleteForm task={task} done={done} />,
    },
    {
      key: 'inspect',
      label: t('Inspect'),
      icon: IconEye,
      hidden: !inspect || task.status !== 'awaiting_inspection',
      form: (done) => <InspectForm task={task} done={done} />,
    },
    {
      key: 'reopen',
      label: t('Reopen'),
      icon: IconRotate,
      hidden: !inspect || (task.status !== 'awaiting_inspection' && task.status !== 'done'),
      form: (done) => <ReopenForm task={task} done={done} />,
    },
    {
      key: 'issue',
      label: t('Report issue'),
      icon: IconAlertTriangle,
      hidden: !work,
      form: (done) => <IssueForm task={task} done={done} />,
    },
  ];
};

const Checklist = ({ task }: { task: TaskRecord }) => {
  const { t } = useTranslation('pms');

  if (!task.checklist.length) return null;

  return (
    <DetailSection title={t('Checklist')}>
      {task.checklist.map((line) => (
        <DetailRow key={line.label} label={line.label} icon={FIELD_ICONS.status}>
          <YesNo value={line.done} />
        </DetailRow>
      ))}
    </DetailSection>
  );
};

const Times = ({ task }: { task: TaskRecord }) => {
  const { t } = useTranslation('pms');
  const time = FIELD_ICONS.time;

  return (
    <DetailSection title={t('Progress')}>
      <DetailRow label={t('cleaning-deadline', 'Cleaning deadline')} icon={FIELD_ICONS.date}>
        {task.dueAt && <DateTimeText propertyId={task.propertyId} value={task.dueAt} />}
      </DetailRow>
      <DetailRow label={t('Started')} icon={time}>
        {task.startedAt && <DateTimeText propertyId={task.propertyId} value={task.startedAt} />}
      </DetailRow>
      <DetailRow label={t('Completed')} icon={time}>
        {task.completedAt && <DateTimeText propertyId={task.propertyId} value={task.completedAt} />}
      </DetailRow>
      <DetailRow label={t('Inspected')} icon={time}>
        {task.inspectedAt && <DateTimeText propertyId={task.propertyId} value={task.inspectedAt} />}
      </DetailRow>
      {task.inspectedBy && (
        <DetailRow label={t('Inspected by')} icon={FIELD_ICONS.member}>
          <MemberName id={task.inspectedBy} />
        </DetailRow>
      )}
    </DetailSection>
  );
};

const Facts = ({ task }: { task: TaskRecord }) => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();
  const { open } = useOpenRecord();

  return (
    <DetailSection title={t('Task')}>
      <DetailRow label={t('Room')} icon={FIELD_ICONS.room}>
        <RowButton onClick={() => open({ contentType: RECORDS.room.type, contentId: task.roomId })}>
          {t('Room {{number}}', { number: task.roomNumber })}
        </RowButton>
      </DetailRow>
      <DetailRow label={t('Property')} icon={FIELD_ICONS.property}>
        {task.propertyName}
      </DetailRow>
      <DetailRow label={t('Type')} icon={FIELD_ICONS.type}>
        {valueName(task.type)}
      </DetailRow>
      <DetailRow label={t('Priority')} icon={FIELD_ICONS.priority}>
        <StatusBadge status={task.priority} />
      </DetailRow>
      <DetailRow label={t('Assignee')} icon={FIELD_ICONS.member}>
        <MemberName id={task.assigneeId} />
      </DetailRow>
      <DetailRow label={t('Work notes')} icon={FIELD_ICONS.note}>
        {task.notes}
      </DetailRow>
    </DetailSection>
  );
};

const TaskDetailOf = ({ task }: { task: TaskRecord }) => (
  <WithActions
    actions={useDetailActions(task)}
    top={
      <RecordNotes
        subject={{ type: 'housekeeping_task', id: task.id }}
        propertyId={task.propertyId}
      />
    }
  >
    <Facts task={task} />
    <Times task={task} />
    <Checklist task={task} />
  </WithActions>
);

export const TaskDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useOne(contentId)}>{(task) => <TaskDetailOf task={task} />}</Loaded>
);
