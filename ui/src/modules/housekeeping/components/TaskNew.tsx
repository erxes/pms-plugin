import { useMutation } from '@tanstack/react-query';
import type { TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowDateTime } from '~/components/DateRows.tsx';
import { PanelForm, RowSelect, RowTextarea } from '~/components/Panel.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { pick, optional, stringOf, text } from '~/lib/form.ts';
import { useAfterSave } from '~/lib/mutate.ts';
import { useProperty, useTimezone } from '~/lib/property.tsx';
import { orpc } from '~/orpc.ts';
import { PropertyRow } from '@/rooms/Pickers.tsx';
import { RoomSelect } from '@/rooms/components/RoomSelect.tsx';
import { roomOf } from '@/rooms/utils/roomOf.ts';
import { MemberField } from '~/components/MemberField.tsx';
import { whenOf } from '@/housekeeping/utils/options.ts';
import { PRIORITIES, TASK_TYPES } from '@/housekeeping/constants/tasks.ts';

export const TaskNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');
  const { property } = useProperty();
  const [propertyId, setPropertyId] = useState(stringOf(defaults.propertyId) ?? property?.id);

  const timezone = useTimezone(propertyId ?? property?.id);

  const create = useMutation(
    orpc.housekeeping.create.mutationOptions(useAfterSave((task) => onCreated(task.id))),
  );

  const save = (form: FormData) =>
    create.mutate({
      roomId: roomOf(form) ?? '',
      type: pick(TASK_TYPES, text(form, 'type'), 'stayover'),
      priority: pick(PRIORITIES, text(form, 'priority'), 'normal'),
      assigneeId: optional(form, 'assigneeId'),
      dueAt: whenOf(form, 'dueAt', timezone),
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
      {!defaults.roomId && (
        <PropertyRow value={propertyId ?? property?.id} onChange={setPropertyId} />
      )}
      <RoomSelect
        key={propertyId}
        propertyId={propertyId ?? property?.id}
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
