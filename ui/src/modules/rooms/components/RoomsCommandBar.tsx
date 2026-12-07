import { IconSparkles, IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import {
  Button,
  CommandBar,
  DropdownMenu,
  RecordTable,
  Separator,
  toast,
  useConfirm,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useAccess } from '~/lib/access.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { useLabel } from '~/lib/format.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { EDITABLE_ROOM_STATUSES } from '@/rooms/constants/roomOptions.ts';

type Listed = Outputs['room']['list']['items'][number];

/** The ticked rooms' new housekeeping status; occupied rooms are skipped and named. */
const StatusMenu = ({
  propertyId,
  ids,
  onDone,
}: {
  propertyId: string;
  ids: string[];
  onDone: () => void;
}) => {
  const { t } = useTranslation('pms');
  const name = useLabel();

  const setStatus = useMutation(
    orpc.room.setStatusMany.mutationOptions(
      useAfterChange(({ skipped }) => {
        onDone();

        if (skipped.length) {
          toast({
            title: t('rooms-skipped-occupied', {
              defaultValue: 'Skipped occupied rooms: {{rooms}}',
              rooms: skipped.map((room) => room.number).join(', '),
            }),
          });
        }
      }),
    ),
  );

  return (
    <DropdownMenu>
      <DropdownMenu.Trigger render={<Button variant="secondary" disabled={setStatus.isPending} />}>
        <IconSparkles />
        {t('Set status')}
      </DropdownMenu.Trigger>
      <DropdownMenu.Content>
        {EDITABLE_ROOM_STATUSES.map((status) => (
          <DropdownMenu.Item
            key={status}
            onClick={() => setStatus.mutate({ propertyId, ids, status })}
          >
            {name(status)}
          </DropdownMenu.Item>
        ))}
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};

/** Deletes the ticked rooms after a confirm; one with past stays is archived instead. */
const DeleteRooms = ({
  propertyId,
  ids,
  onDone,
}: {
  propertyId: string;
  ids: string[];
  onDone: () => void;
}) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const labels = useConfirmLabels();
  const remove = useMutation(orpc.room.removeMany.mutationOptions(useAfterChange(onDone)));

  return (
    <Button
      variant="secondary"
      tone="destructive"
      disabled={remove.isPending}
      onClick={() => {
        void confirm({
          message: t('rooms-delete-many', {
            defaultValue: 'Delete {{count}} rooms?',
            count: ids.length,
          }),
          options: {
            ...labels,
            description: t(
              'rooms-delete-many-hint',
              'A room with past stays is archived instead, so its history stays.',
            ),
            okLabel: t('Delete'),
          },
        }).then(() => remove.mutate({ propertyId, ids }));
      }}
    >
      <IconTrash />
      {t('Delete')}
    </Button>
  );
};

/** Sets the ticked rooms' housekeeping status, or deletes them, together. */
export const RoomsCommandBar = ({ rows, propertyId }: { rows: Listed[]; propertyId: string }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { table } = RecordTable.useRecordTable();
  const selection = RecordTable.useRecordTableState((state) => state.rowSelection);
  const ids = rows.filter((row) => selection[row.id]).map((row) => row.id);
  const clear = () => table.setRowSelection({});

  return (
    <CommandBar open={ids.length > 0}>
      <CommandBar.Bar>
        <CommandBar.Value onClose={clear}>
          {t('{{count}} picked', { count: ids.length })}
        </CommandBar.Value>
        {can('pms.room.status') && (
          <>
            <Separator.Inline />
            <StatusMenu propertyId={propertyId} ids={ids} onDone={clear} />
          </>
        )}
        {can('pms.room.manage') && (
          <>
            <Separator.Inline />
            <DeleteRooms propertyId={propertyId} ids={ids} onDone={clear} />
          </>
        )}
      </CommandBar.Bar>
    </CommandBar>
  );
};
