import { useMutation } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FormSelect, FormSheet, FormSwitch, FormTextarea, SaveForm } from '../components/Forms.tsx';
import type { Task } from '../lib/api.ts';
import { checked, text } from '../lib/form.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';
import { CATEGORIES, pick, PRIORITIES } from './options.ts';

const IssueForm = ({ task, onClose }: { task: Task; onClose: () => void }) => {
  const { t } = useTranslation('pms');

  const report = useMutation(
    orpc.housekeeping.reportIssue.mutationOptions(useAfterChange(onClose)),
  );

  const save = (form: FormData) =>
    report.mutate({
      id: task.id,
      description: text(form, 'description'),
      category: pick(CATEGORIES, text(form, 'category'), 'other'),
      priority: pick(PRIORITIES, text(form, 'priority'), 'normal'),
      outOfOrder: checked(form, 'outOfOrder'),
    });

  return (
    <SaveForm
      save={save}
      error={report.error}
      pending={report.isPending}
      submit={t('Send to maintenance')}
    >
      <FormTextarea label={t('What is wrong')} name="description" required rows={3} />
      <div className="grid grid-cols-2 gap-4">
        <FormSelect
          label={t('Category')}
          name="category"
          options={CATEGORIES}
          defaultValue="other"
        />
        <FormSelect
          label={t('Priority')}
          name="priority"
          options={PRIORITIES}
          defaultValue="normal"
        />
      </div>
      <FormSwitch label={t('Take the room out of order')} name="outOfOrder" />
    </SaveForm>
  );
};

export const IssueSheet = ({ task, onClose }: { task: Task | null; onClose: () => void }) => {
  const { t } = useTranslation('pms');

  return (
    <FormSheet
      open={task !== null}
      onClose={onClose}
      title={`${t('Report an issue in room')} ${task?.roomNumber ?? ''}`}
    >
      {task && <IssueForm task={task} onClose={onClose} />}
    </FormSheet>
  );
};
