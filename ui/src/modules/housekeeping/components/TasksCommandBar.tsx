import { IconX } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, CommandBar, RecordTable, SelectMember, Separator, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { Task } from '~/lib/api.ts';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { assignableMembers } from '~/lib/members.ts';

/** Assigns the ticked tasks to one housekeeper, or cancels them, together. */
export const TasksCommandBar = ({ rows, propertyId }: { rows: Task[]; propertyId: string }) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const labels = useConfirmLabels();
  const { table } = RecordTable.useRecordTable();
  const selection = RecordTable.useRecordTableState((state) => state.rowSelection);
  const picked = rows.filter((row) => selection[row.id]);
  const ids = picked.map((row) => row.id);
  const clear = () => table.setRowSelection({});
  const assign = useMutation(orpc.housekeeping.assignMany.mutationOptions(useAfterChange(clear)));
  const cancel = useMutation(orpc.housekeeping.cancelMany.mutationOptions(useAfterChange(clear)));

  return (
    <CommandBar open={picked.length > 0}>
      <CommandBar.Bar>
        <CommandBar.Value onClose={clear}>
          {t('{{count}} picked', { count: picked.length })}
        </CommandBar.Value>
        <Separator.Inline />
        <SelectMember.Field
          className="w-48"
          value={null}
          members={assignableMembers(propertyId, 'housekeeping')}
          placeholder={t('Assign to')}
          noneLabel={t('Unassigned')}
          disabled={assign.isPending}
          onValueChange={(assigneeId) => assign.mutate({ propertyId, ids, assigneeId })}
        />
        <Separator.Inline />
        <Button
          variant="secondary"
          tone="destructive"
          disabled={cancel.isPending}
          onClick={() => {
            void confirm({
              message: t('tasks-cancel-many', {
                defaultValue: 'Cancel {{count}} tasks?',
                count: picked.length,
              }),
              options: { ...labels, okLabel: t('Cancel tasks') },
            }).then(() => cancel.mutate({ propertyId, ids }));
          }}
        >
          <IconX />
          {t('Cancel tasks')}
        </Button>
      </CommandBar.Bar>
    </CommandBar>
  );
};
