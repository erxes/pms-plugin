import { IconCalendarEvent, IconLabel, IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, type RecordTableColumnDef, TextField, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { column, TextCell } from '~/components/RecordList.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import type { ReservationTag } from '@/reservations/types/tags.ts';

const DeleteCell = ({ tag }: { tag: ReservationTag }) => {
  const { t } = useTranslation('pms');
  const { confirm } = useConfirm();
  const labels = useConfirmLabels();
  const remove = useMutation(orpc.reservation.deleteTag.mutationOptions(useAfterChange()));

  return (
    <Button
      variant="cell"
      size="icon"
      tone="muted"
      className="h-full w-full"
      aria-label={t('Delete the tag {{name}}', { name: tag.name })}
      disabled={remove.isPending}
      onClick={() => {
        void confirm({
          message: t('Delete the tag “{{name}}”?', { name: tag.name }),
          options: {
            ...labels,
            description: t('It is taken off every reservation that has it.'),
            okLabel: t('Delete'),
          },
        }).then(() => remove.mutate({ id: tag.id }));
      }}
    >
      <IconTrash className="size-4" />
    </Button>
  );
};

const NameField = ({ tag }: { tag: ReservationTag }) => {
  const { t } = useTranslation('pms');
  const rename = useMutation(orpc.reservation.renameTag.mutationOptions(useAfterChange()));

  return (
    <TextField
      scope={`pms-tags.${tag.id}.name`}
      value={tag.name}
      placeholder={t('Tag name')}
      onSave={(next) => {
        const name = next.trim();

        if (name && name !== tag.name) rename.mutate({ id: tag.id, name });
      }}
    />
  );
};

/** The tags table: names edited in place and a delete button for who may change the list. */
export const useTagColumns = (manages: boolean): RecordTableColumnDef<ReservationTag>[] => {
  const { t } = useTranslation('pms');

  return [
    ...(manages
      ? [
          {
            id: 'more',
            header: () => null,
            cell: ({ row }) => <DeleteCell tag={row.original} />,
            size: 33,
          } satisfies RecordTableColumnDef<ReservationTag>,
        ]
      : []),
    column<ReservationTag>('name', t('Name'), IconLabel, 280, (tag) =>
      manages ? <NameField tag={tag} /> : <TextCell>{tag.name}</TextCell>,
    ),
    column<ReservationTag>('reservations', t('Reservations'), IconCalendarEvent, 140, (tag) => (
      <TextCell align="end">{tag.reservations}</TextCell>
    )),
  ];
};
