import {
  IconArchive,
  IconBarrierBlock,
  IconCircleDot,
  IconPlayerPlay,
  IconTrash,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import type { TRecordDraftProps, TRecordSlotProps } from 'erxes-ui';
import { useConfirm, useRecordPanel } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ActionsMenu, WithActions } from '~/components/Actions.tsx';
import { RecordNotes } from '~/components/RecordNotes.tsx';
import type { DetailAction, PanelAction } from '~/components/Actions.tsx';
import { RowActionItems } from '~/components/RecordList.tsx';
import { Loaded, PanelTitle } from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Room } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { OneOrMany } from '~/components/OneOrMany.tsx';
import { RoomForm } from './RoomForm.tsx';
import { RoomBulkForm } from './RoomBulkForm.tsx';
import { BlockForm, RoomBlocksList, StatusForm } from './RoomStatus.tsx';
import { useRoomBlocks } from '@/rooms/hooks/useRoomBlocks.ts';
import { useConfirmLabels } from '~/lib/confirm.ts';
import { stringOf } from '~/lib/form.ts';
import { isBlockState } from '@/rooms/utils/roomStates.ts';

const useOne = (id: string) => useQuery(orpc.room.get.queryOptions({ input: { id } }));

export const RoomTitle = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');
  const room = useOne(contentId);

  return (
    <PanelTitle
      loading={room.isPending}
      error={room.error}
      status={room.data?.archivedAt ? 'archived' : room.data?.state}
    >
      {room.data && t('Room {{number}}', { number: room.data.number })}
    </PanelTitle>
  );
};

/** What the member may do to the room, for its panel's menu and its row's menu. */
const useRoomActions = (id: string): PanelAction[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const room = useOne(id);
  const blocks = useRoomBlocks(room.data, true);
  const release = useMutation(orpc.room.unblock.mutationOptions(useAfterChange()));
  const panel = useRecordPanel();

  const afterRemoval = useAfterChange(() => panel?.dismiss());
  const archive = useMutation(orpc.room.archive.mutationOptions(afterRemoval));
  const remove = useMutation(orpc.room.remove.mutationOptions(afterRemoval));

  const block = blocks.current;
  const statusable = can('pms.room.status');
  const manages = can('pms.room.manage');

  if (!room.data || (!statusable && !manages)) return [];

  const number = room.data.number;
  const canRemove = manages && !room.data.archivedAt;

  return [
    {
      label: t('Put back in service'),
      icon: IconPlayerPlay,
      hidden: !statusable || !block || !isBlockState(room.data.state),
      onClick: () =>
        void confirm({
          message: t(
            'back-in-service',
            'Put room {{number}} back in service? It is marked dirty.',
            {
              number,
            },
          ),
          options: confirmLabels,
        }).then(() => block && release.mutate({ id: block.id })),
    },
    {
      label: t('Archive'),
      icon: IconArchive,
      hidden: !canRemove,
      onClick: () =>
        void confirm({
          message: t('archive-room', 'Archive room {{number}}? It will stop accepting bookings.', {
            number,
          }),
          options: confirmLabels,
        }).then(() => archive.mutate({ id })),
    },
    {
      label: t('Delete'),
      icon: IconTrash,
      hidden: !canRemove,
      destructive: true,
      onClick: () =>
        void confirm({
          message: t(
            'delete-room',
            'Delete room {{number}}? A room with bookings or stays is archived instead: it stops selling and its bookings are kept.',
            { number },
          ),
          options: confirmLabels,
        }).then(() => remove.mutate({ id })),
    },
  ];
};

export const RoomActions = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');

  return <ActionsMenu label={t('Room actions')} actions={useRoomActions(contentId)} />;
};

export const RoomRowActions = ({ id }: { id: string }) => (
  <RowActionItems actions={useRoomActions(id)} />
);

const useDetailActions = (room: Room): DetailAction[] => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const statusable = can('pms.room.status');

  return [
    {
      key: 'status',
      label: t('Change status'),
      icon: IconCircleDot,
      hidden: !statusable || room.status === 'occupied',
      form: (done) => <StatusForm room={room} onDone={done} />,
    },
    {
      key: 'block',
      label: t('Take out of order or service'),
      icon: IconBarrierBlock,
      hidden: !statusable,
      form: (done) => <BlockForm room={room} onDone={done} />,
    },
  ];
};

const RoomDetailOf = ({ room }: { room: Room }) => {
  const { can } = useAccess();

  return (
    <WithActions
      actions={useDetailActions(room)}
      top={<RecordNotes subject={{ type: 'room', id: room.id }} propertyId={room.propertyId} />}
    >
      <RoomForm
        key={room.updatedAt.toString()}
        room={room}
        readOnly={!can('pms.room.manage') || Boolean(room.archivedAt)}
      />
    </WithActions>
  );
};

export const RoomDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useOne(contentId)}>{(room) => <RoomDetailOf room={room} />}</Loaded>
);

export const RoomBlocks = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useOne(contentId)}>{(room) => <RoomBlocksList room={room} />}</Loaded>
);

export const RoomNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('pms');

  const place = {
    propertyId: stringOf(defaults.propertyId),
    roomTypeId: stringOf(defaults.roomTypeId),
  };

  return (
    <OneOrMany
      toMany={t('Add rooms in bulk')}
      toOne={t('Add one room')}
      many={<RoomBulkForm defaults={place} onClose={onCancel} />}
      one={<RoomForm defaults={place} onSaved={(room) => onCreated(room.id)} onCancel={onCancel} />}
    />
  );
};
