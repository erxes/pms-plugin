import { IconCalendarEvent, IconCalendarPlus, IconLabel, IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import {
  Combobox,
  Command,
  Popover,
  RecordTable,
  RecordTableInlineCell,
  type RecordTableColumnDef,
  TextField,
  useFormat,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { column, TextCell } from '~/components/RecordList.tsx';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { TagColorPicker, TagDot } from '@/reservations/components/tags/TagSwatch.tsx';
import { useDeleteTags } from '@/reservations/components/tags/useDeleteTags.ts';
import type { ReservationTag } from '@/reservations/types/tags.ts';

const MoreCell = ({ tag }: { tag: ReservationTag }) => {
  const { t } = useTranslation('pms');
  const remove = useDeleteTags();

  return (
    <Popover>
      <Popover.Trigger
        render={
          <RecordTable.MoreButton
            className="h-full w-full"
            aria-label={t('Actions for the tag {{name}}', { name: tag.name })}
          />
        }
      />
      <Combobox.Content>
        <Command shouldFilter={false}>
          <Command.List>
            <Command.Item
              value="delete"
              variant="destructive"
              disabled={remove.isPending}
              onSelect={() => remove.confirm([tag])}
            >
              <IconTrash /> {t('Delete')}
            </Command.Item>
          </Command.List>
        </Command>
      </Combobox.Content>
    </Popover>
  );
};

const NameCell = ({ tag }: { tag: ReservationTag }) => {
  const { t } = useTranslation('pms');
  const update = useMutation(orpc.reservation.updateTag.mutationOptions(useAfterChange()));

  return (
    <div className="flex h-full items-center gap-1 pl-1.5">
      <TagColorPicker
        color={tag.color}
        disabled={update.isPending}
        onChange={(color) => update.mutate({ id: tag.id, color })}
      />
      <div className="min-w-0 flex-1">
        <TextField
          scope={`pms-tags.${tag.id}.name`}
          value={tag.name}
          placeholder={t('Tag name')}
          onSave={(next) => {
            const name = next.trim();

            if (name && name !== tag.name) update.mutate({ id: tag.id, name });
          }}
        />
      </div>
    </div>
  );
};

const CreatedCell = ({ tag }: { tag: ReservationTag }) => {
  const format = useFormat();

  return <TextCell>{format.date(tag.createdAt)}</TextCell>;
};

/**
 * The tags table. Who may change the list ticks tags to delete them together, recolours and
 * renames them in place, and deletes one from its row menu.
 */
export const useTagColumns = (manages: boolean): RecordTableColumnDef<ReservationTag>[] => {
  const { t } = useTranslation('pms');

  return [
    ...(manages
      ? [
          RecordTable.checkboxColumnOf<ReservationTag>(),
          {
            id: 'more',
            header: () => null,
            cell: ({ row }) => <MoreCell tag={row.original} />,
            size: 33,
          } satisfies RecordTableColumnDef<ReservationTag>,
        ]
      : []),
    column<ReservationTag>('name', t('Name'), IconLabel, 280, (tag) =>
      manages ? (
        <NameCell tag={tag} />
      ) : (
        <RecordTableInlineCell>
          <span className="flex min-w-0 items-center gap-2">
            <TagDot color={tag.color} />
            <span className="truncate">{tag.name}</span>
          </span>
        </RecordTableInlineCell>
      ),
    ),
    column<ReservationTag>('reservations', t('Reservations'), IconCalendarEvent, 140, (tag) => (
      <TextCell align="end">{tag.reservations}</TextCell>
    )),
    column<ReservationTag>('createdAt', t('Created'), IconCalendarPlus, 160, (tag) => (
      <CreatedCell tag={tag} />
    )),
  ];
};
