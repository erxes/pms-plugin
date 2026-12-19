import { IconUserOff } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, CommandBar, RecordList, Separator, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { DeskBooking } from './DeskRow.tsx';

/** Marks the picked overdue arrivals no-shows in one go, each with the property's no-show fee. */
export const DeskNoShowBar = ({
  rows,
  propertyId,
}: {
  rows: DeskBooking[];
  propertyId: string;
}) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const labels = useConfirmLabels();
  const selection = RecordList.useSelection();
  // A booking that left the queue stays picked until cleared: act only on the rows still shown.
  const picked = rows.filter((row) => selection.has(row.id)).map((row) => row.id);

  const noShow = useMutation(
    orpc.reservation.noShowMany.mutationOptions(useAfterChange(selection.clear)),
  );

  const mark = () =>
    void confirm({
      message: t('desk-no-show-many', {
        defaultValue: 'Mark {{count}} bookings no-shows?',
        count: picked.length,
      }),
      options: { ...labels, description: t('no-show-hint'), okLabel: t('Mark no-show') },
    }).then(() => noShow.mutate({ propertyId, ids: picked }));

  return (
    <CommandBar open={picked.length > 0}>
      <CommandBar.Bar>
        <CommandBar.Value onClose={selection.clear}>
          {t('{{count}} picked', { count: picked.length })}
        </CommandBar.Value>
        <Separator.Inline />
        <Button variant="secondary" tone="destructive" disabled={noShow.isPending} onClick={mark}>
          <IconUserOff aria-hidden />
          {t('Mark no-show')}
        </Button>
      </CommandBar.Bar>
    </CommandBar>
  );
};
