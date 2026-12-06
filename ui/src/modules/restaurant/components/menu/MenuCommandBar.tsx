import { IconEye, IconEyeOff } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, CommandBar, RecordTable, Separator } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { OutletItem } from '@/restaurant/types.ts';

/** Puts the ticked dishes and drinks on sale or takes them off, at once. */
export const MenuCommandBar = ({
  rows,
  propertyId,
}: {
  rows: OutletItem[];
  propertyId: string;
}) => {
  const { t } = useTranslation('pms');
  const { table } = RecordTable.useRecordTable();
  const selection = RecordTable.useRecordTableState((state) => state.rowSelection);
  const ids = rows.filter((row) => selection[row.id]).map((row) => row.id);

  const set = useMutation(
    orpc.outlet.setActive.mutationOptions(useAfterChange(() => table.setRowSelection({}))),
  );

  return (
    <CommandBar open={ids.length > 0}>
      <CommandBar.Bar>
        <CommandBar.Value onClose={() => table.setRowSelection({})}>
          {t('{{count}} picked', { count: ids.length })}
        </CommandBar.Value>
        <Separator.Inline />
        <Button
          variant="secondary"
          disabled={set.isPending}
          onClick={() => set.mutate({ propertyId, ids, active: true })}
        >
          <IconEye />
          {t('Put on sale')}
        </Button>
        <Button
          variant="secondary"
          disabled={set.isPending}
          onClick={() => set.mutate({ propertyId, ids, active: false })}
        >
          <IconEyeOff />
          {t('Take off sale')}
        </Button>
      </CommandBar.Bar>
    </CommandBar>
  );
};
