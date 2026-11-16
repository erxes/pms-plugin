import { useMutation } from '@tanstack/react-query';
import type { TRecordDraftProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RowDateTime } from '~/components/DateRows.tsx';
import { PanelForm, RowSelect, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { optional, text } from '~/lib/form.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { useProperty } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { RoomSelect, roomOf } from '@/rooms/Pickers.tsx';
import { MemberField } from '~/components/MemberField.tsx';
import { pick, PRIORITIES, TASK_TYPES, whenOf } from './options.ts';

const stringOf = (value: unknown) => (typeof value === 'string' ? value : undefined);

export const TaskNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const { property } = useProperty();

  const create = useMutation(
    orpc.housekeeping.create.mutationOptions(useAfterChange((task) => onCreated(task.id))),
  );

  const save = (form: FormData) =>
    create.mutate({
      roomId: roomOf(form) ?? '',
      type: pick(TASK_TYPES, text(form, 'type'), 'stayover'),
      priority: pick(PRIORITIES, text(form, 'priority'), 'normal'),
      assigneeId: optional(form, 'assigneeId'),
      dueAt: whenOf(form, 'dueAt'),
      notes: text(form, 'notes'),
    });

  return (
    <PanelForm
      save={save}
      onCancel={onCancel}
      pending={create.isPending}
      error={create.error}
      submit={t('Create task')}
      next={t('task-next', 'It shows on the Housekeeping board for the assignee.')}
    >
      <RoomSelect
        propertyId={stringOf(defaults.propertyId) ?? property?.id}
        defaultValue={stringOf(defaults.roomId)}
      />
      <RowSelect
        label={t('Type')}
        icon={FIELD_ICONS.type}
        name="type"
        options={TASK_TYPES}
        defaultValue="stayover"
      />
      <RowSelect
        label={t('Priority')}
        icon={FIELD_ICONS.priority}
        name="priority"
        options={PRIORITIES}
        defaultValue="normal"
      />
      <MemberField label={t('Assignee')} name="assigneeId" />
      <RowDateTime label={t('Due')} icon={FIELD_ICONS.date} name="dueAt" />
      <RowTextarea label={t('Notes')} icon={FIELD_ICONS.note} name="notes" rows={3} />
    </PanelForm>
  );
};
