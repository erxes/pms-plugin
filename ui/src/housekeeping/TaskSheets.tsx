import { useMutation } from '@tanstack/react-query';
import { useFormat } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FormInput,
  FormSelect,
  FormSheet,
  FormTextarea,
  ReasonSheet,
  SaveForm,
} from '../components/Forms.tsx';
import { RoomPicker, roomOf } from '../frontdesk/RoomPicker.tsx';
import type { Task } from '../lib/api.ts';
import { text } from '../lib/form.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { MemberField } from './MemberField.tsx';
import { LOCAL_TIME, pick, PRIORITIES, TASK_TYPES, whenOf } from './options.ts';

const NewTaskForm = ({ propertyId, onClose }: { propertyId: string; onClose: () => void }) => {
  const { t } = useTranslation('pms');
  const [assigneeId, setAssigneeId] = useState<string | null>(null);
  const create = useMutation(orpc.housekeeping.create.mutationOptions(useAfterChange(onClose)));

  const save = (form: FormData) =>
    create.mutate({
      roomId: roomOf(form) ?? '',
      type: pick(TASK_TYPES, text(form, 'type'), 'stayover'),
      priority: pick(PRIORITIES, text(form, 'priority'), 'normal'),
      assigneeId,
      dueAt: whenOf(form, 'dueAt'),
      notes: text(form, 'notes'),
    });

  return (
    <SaveForm save={save} error={create.error} pending={create.isPending}>
      <RoomPicker label={t('Room')} propertyId={propertyId} />
      <div className="grid grid-cols-2 gap-4">
        <FormSelect label={t('Type')} name="type" options={TASK_TYPES} defaultValue="stayover" />
        <FormSelect
          label={t('Priority')}
          name="priority"
          options={PRIORITIES}
          defaultValue="normal"
        />
      </div>
      <MemberField label={t('Assignee')} value={assigneeId} onChange={setAssigneeId} />
      <FormInput label={t('Due')} name="dueAt" type="datetime-local" />
      <FormTextarea label={t('Notes')} name="notes" rows={3} />
    </SaveForm>
  );
};

export const NewTaskSheet = ({
  propertyId,
  open,
  onClose,
}: {
  propertyId: string;
  open: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');

  return (
    <FormSheet open={open} onClose={onClose} title={t('New task')}>
      <NewTaskForm propertyId={propertyId} onClose={onClose} />
    </FormSheet>
  );
};

const AssignForm = ({ task, onClose }: { task: Task; onClose: () => void }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const [assigneeId, setAssigneeId] = useState(task.assigneeId);
  const assign = useMutation(orpc.housekeeping.assign.mutationOptions(useAfterChange(onClose)));

  const save = (form: FormData) =>
    assign.mutate({
      id: task.id,
      assigneeId,
      priority: pick(PRIORITIES, text(form, 'priority'), task.priority),
      dueAt: whenOf(form, 'dueAt'),
    });

  return (
    <SaveForm save={save} error={assign.error} pending={assign.isPending}>
      <MemberField label={t('Assignee')} value={assigneeId} onChange={setAssigneeId} />
      <FormSelect
        label={t('Priority')}
        name="priority"
        options={PRIORITIES}
        defaultValue={task.priority}
      />
      <FormInput
        label={t('Due')}
        name="dueAt"
        type="datetime-local"
        defaultValue={task.dueAt ? format.date(task.dueAt, LOCAL_TIME) : ''}
      />
    </SaveForm>
  );
};

export const AssignSheet = ({ task, onClose }: { task: Task | null; onClose: () => void }) => {
  const { t } = useTranslation('pms');

  return (
    <FormSheet open={task !== null} onClose={onClose} title={t('Assign')}>
      {task && <AssignForm task={task} onClose={onClose} />}
    </FormSheet>
  );
};

const RESULTS = ['pass', 'fail'] as const;

const InspectForm = ({ task, onClose }: { task: Task; onClose: () => void }) => {
  const { t } = useTranslation('pms');
  const inspect = useMutation(orpc.housekeeping.inspect.mutationOptions(useAfterChange(onClose)));

  const save = (form: FormData) =>
    inspect.mutate({
      id: task.id,
      passed: text(form, 'result') === 'pass',
      notes: text(form, 'notes'),
    });

  return (
    <SaveForm save={save} error={inspect.error} pending={inspect.isPending}>
      <FormSelect
        label={t('Result')}
        name="result"
        options={RESULTS}
        names={{ pass: t('Passed'), fail: t('Failed: clean again') }}
        defaultValue="pass"
      />
      <FormTextarea label={t('Notes')} name="notes" rows={3} defaultValue={task.notes} />
    </SaveForm>
  );
};

export const InspectSheet = ({ task, onClose }: { task: Task | null; onClose: () => void }) => {
  const { t } = useTranslation('pms');

  return (
    <FormSheet
      open={task !== null}
      onClose={onClose}
      title={`${t('Inspect room')} ${task?.roomNumber ?? ''}`}
    >
      {task && <InspectForm task={task} onClose={onClose} />}
    </FormSheet>
  );
};

export const ReopenSheet = ({ task, onClose }: { task: Task | null; onClose: () => void }) => {
  const { t } = useTranslation('pms');
  const reopen = useMutation(orpc.housekeeping.reopen.mutationOptions(useAfterChange(onClose)));

  return (
    <ReasonSheet
      open={task !== null}
      onClose={onClose}
      title={t('Reopen task')}
      submit={t('Reopen')}
      mutation={reopen}
      onSubmit={(reason) => task && reopen.mutate({ id: task.id, notes: reason })}
    />
  );
};
