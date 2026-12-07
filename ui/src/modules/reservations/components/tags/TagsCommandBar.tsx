import { IconTrash } from '@tabler/icons-react';
import { Button, CommandBar, RecordTable, Separator } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useDeleteTags } from '@/reservations/components/tags/useDeleteTags.ts';
import type { ReservationTag } from '@/reservations/types/tags.ts';

/** Deletes the ticked tags together. */
export const TagsCommandBar = ({ rows }: { rows: ReservationTag[] }) => {
  const { t } = useTranslation('pms');
  const { table } = RecordTable.useRecordTable();
  const selection = RecordTable.useRecordTableState((state) => state.rowSelection);
  const picked = rows.filter((row) => selection[row.id]);
  const remove = useDeleteTags(() => table.setRowSelection({}));

  return (
    <CommandBar open={picked.length > 0}>
      <CommandBar.Bar>
        <CommandBar.Value onClose={() => table.setRowSelection({})}>
          {t('{{count}} picked', { count: picked.length })}
        </CommandBar.Value>
        <Separator.Inline />
        <Button
          variant="secondary"
          tone="destructive"
          disabled={remove.isPending}
          onClick={() => remove.confirm(picked)}
        >
          <IconTrash />
          {t('Delete')}
        </Button>
      </CommandBar.Bar>
    </CommandBar>
  );
};
