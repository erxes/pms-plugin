import { TZDate } from '@date-fns/tz';
import { useTimezone } from '~/lib/property.tsx';
import { useMutation } from '@tanstack/react-query';
import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowDateTime } from '~/components/DateRows.tsx';
import { PanelForm, RowSelect, RowSwitch, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useAccess } from '~/lib/access.tsx';
import { pick, checked, optional, text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { MemberField } from '~/components/MemberField.tsx';
import { CATEGORIES } from '@/maintenance/constants/categories.ts';
import { LOCAL_TIME, PRIORITIES } from '@/housekeeping/constants/tasks.ts';
import { whenOf } from '@/housekeeping/utils/options.ts';
import type { FormProps } from '@/housekeeping/types/task.ts';
import { RESULTS } from '@/housekeeping/constants/inspection.ts';

export const AssignForm = ({ task, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const assign = useMutation(orpc.housekeeping.assign.mutationOptions(useAfterSave(done)));
  const timezone = useTimezone(task.propertyId);
  const due = task.dueAt ? new Date(task.dueAt).getTime() : null;

  const save = (form: FormData) =>
    assign.mutate({
      id: task.id,
      assigneeId: optional(form, 'assigneeId'),
      priority: pick(PRIORITIES, text(form, 'priority'), task.priority),
      dueAt: whenOf(form, 'dueAt', timezone),
    });

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={assign.isPending}
      error={assign.error}
      submit={t('Assign')}
    >
      <MemberField
        label={t('Assignee')}
        name="assigneeId"
        defaultValue={task.assigneeId}
        propertyId={task.propertyId}
        work="housekeeping"
      />
      <RowSelect
        label={t('Priority')}
        icon={FIELD_ICONS.priority}
        name="priority"
        options={PRIORITIES}
        defaultValue={task.priority}
      />
      <RowDateTime
        label={t('cleaning-deadline', 'Cleaning deadline')}
        icon={FIELD_ICONS.date}
        name="dueAt"
        key={timezone}
        defaultValue={
          due === null ? '' : format.date(timezone ? new TZDate(due, timezone) : due, LOCAL_TIME)
        }
      />
    </PanelForm>
  );
};

export const CompleteForm = ({ task, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const complete = useMutation(orpc.housekeeping.complete.mutationOptions(useAfterSave(done)));

  const save = (form: FormData) =>
    complete.mutate({
      id: task.id,
      checklist: task.checklist.map((line, index) => ({
        label: line.label,
        done: checked(form, `line-${index}`),
      })),
      notes: text(form, 'notes'),
    });

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={complete.isPending}
      error={complete.error}
      submit={t('Complete')}
    >
      {task.checklist.map((line, index) => (
        <RowSwitch
          key={line.label}
          label={line.label}
          icon={FIELD_ICONS.status}
          name={`line-${index}`}
          defaultChecked={line.done}
        />
      ))}
      <RowTextarea
        label={t('Work notes')}
        icon={FIELD_ICONS.note}
        name="notes"
        rows={3}
        defaultValue={task.notes}
      />
    </PanelForm>
  );
};

export const InspectForm = ({
  task,
  done,
  initialResult = 'pass',
}: FormProps & { initialResult?: 'pass' | 'fail' }) => {
  const { t } = useTranslation('pms');
  const inspect = useMutation(orpc.housekeeping.inspect.mutationOptions(useAfterSave(done)));

  const save = (form: FormData) =>
    inspect.mutate({
      id: task.id,
      passed: text(form, 'result') === 'pass',
      notes: text(form, 'notes'),
    });

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={inspect.isPending}
      error={inspect.error}
      submit={t('Inspect')}
    >
      <RowSelect
        label={t('Result')}
        icon={FIELD_ICONS.status}
        name="result"
        options={RESULTS}
        names={{ pass: t('Passed'), fail: t('Failed: clean again') }}
        defaultValue={initialResult}
      />
      <RowTextarea
        label={t('Work notes')}
        icon={FIELD_ICONS.note}
        name="notes"
        rows={3}
        defaultValue={task.notes}
      />
    </PanelForm>
  );
};

export const ReopenForm = ({ task, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const reopen = useMutation(orpc.housekeeping.reopen.mutationOptions(useAfterSave(done)));

  return (
    <PanelForm
      save={(form) => reopen.mutate({ id: task.id, notes: text(form, 'reason') })}
      onCancel={done}
      pending={reopen.isPending}
      error={reopen.error}
      submit={t('Reopen')}
    >
      <RowTextarea label={t('Reason')} icon={FIELD_ICONS.note} name="reason" required rows={3} />
    </PanelForm>
  );
};

export const IssueForm = ({ task, done }: FormProps) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const report = useMutation(orpc.housekeeping.reportIssue.mutationOptions(useAfterSave(done)));

  const save = (form: FormData) =>
    report.mutate({
      id: task.id,
      description: text(form, 'description'),
      category: pick(CATEGORIES, text(form, 'category'), 'other'),
      priority: pick(PRIORITIES, text(form, 'priority'), 'normal'),
      outOfOrder: checked(form, 'outOfOrder'),
    });

  return (
    <PanelForm
      save={save}
      onCancel={done}
      pending={report.isPending}
      error={report.error}
      submit={t('Send to maintenance')}
    >
      <RowTextarea
        label={t('What is wrong')}
        icon={FIELD_ICONS.description}
        name="description"
        required
        rows={3}
      />
      <RowSelect
        label={t('Category')}
        icon={FIELD_ICONS.category}
        name="category"
        options={CATEGORIES}
        defaultValue="other"
      />
      <RowSelect
        label={t('Priority')}
        icon={FIELD_ICONS.priority}
        name="priority"
        options={PRIORITIES}
        defaultValue="normal"
      />
      {can('pms.maintenance.manage') && (
        <RowSwitch
          label={t('Out of order')}
          hint={t('out-of-order-hint', 'Nobody can book the room until the order is done')}
          icon={FIELD_ICONS.room}
          name="outOfOrder"
        />
      )}
    </PanelForm>
  );
};
