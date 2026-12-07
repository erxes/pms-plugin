import { IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, CommandBar, RecordTable, Separator, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';

/** Deletes the ticked restrictions together. */
export const RestrictionsCommandBar = ({
  rows,
  propertyId,
}: {
  rows: { id: string }[];
  propertyId: string;
}) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const labels = useConfirmLabels();
  const { table } = RecordTable.useRecordTable();
  const selection = RecordTable.useRecordTableState((state) => state.rowSelection);
  const ids = rows.filter((row) => selection[row.id]).map((row) => row.id);
  const clear = () => table.setRowSelection({});
  const remove = useMutation(orpc.restriction.removeMany.mutationOptions(useAfterChange(clear)));

  return (
    <CommandBar open={ids.length > 0}>
      <CommandBar.Bar>
        <CommandBar.Value onClose={clear}>
          {t('{{count}} picked', { count: ids.length })}
        </CommandBar.Value>
        <Separator.Inline />
        <Button
          variant="secondary"
          tone="destructive"
          disabled={remove.isPending}
          onClick={() => {
            void confirm({
              message: t('restrictions-delete-many', {
                defaultValue: 'Delete {{count}} restrictions?',
                count: ids.length,
              }),
              options: { ...labels, okLabel: t('Delete') },
            }).then(() => remove.mutate({ propertyId, ids }));
          }}
        >
          <IconTrash />
          {t('Delete')}
        </Button>
      </CommandBar.Bar>
    </CommandBar>
  );
};
