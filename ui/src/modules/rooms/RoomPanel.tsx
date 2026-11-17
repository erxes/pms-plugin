import { IconBarrierBlock, IconCircleDot, IconPlayerPlay } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type TRecordDraftProps, type TRecordSlotProps, useConfirm } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import {
  ActionsMenu,
  type DetailAction,
  Loaded,
  PanelTitle,
  WithActions,
} from '~/components/Panel.tsx';
import { useAccess } from '~/lib/access.tsx';
import type { Room } from '~/lib/api.ts';
import { useAfterChange } from '~/lib/mutate.ts';
import { orpc } from '~/orpc.ts';
import { RoomForm } from './RoomForm.tsx';
import {
  BlockForm,
  currentBlock,
  RoomBlocksList,
  StatusForm,
  useRoomBlocks,
} from './RoomStatus.tsx';
import { useConfirmLabels } from '~/lib/confirm.ts';

const useOne = (id: string) => useQuery(orpc.room.get.queryOptions({ input: { id } }));

const OUT: string[] = ['out_of_order', 'out_of_service'];

const stringOf = (value: unknown) => (typeof value === 'string' ? value : undefined);

export const RoomTitle = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');
  const room = useOne(contentId);

  return (
    <PanelTitle loading={room.isPending} error={room.error} status={room.data?.state}>
      {room.data && t('Room {{number}}', { number: room.data.number })}
    </PanelTitle>
  );
};

export const RoomActions = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const { confirm } = useConfirm();
  const confirmLabels = useConfirmLabels();
  const room = useOne(contentId);
  const blocks = useRoomBlocks(room.data, true);
  const release = useMutation(orpc.room.unblock.mutationOptions(useAfterChange()));
  const block = currentBlock(blocks.items);

  if (!room.data || !can('pms.room.status')) return null;

  const number = room.data.number;

  return (
    <ActionsMenu
      label={t('Room actions')}
      actions={[
        {
          label: t('Put back in service'),
          icon: IconPlayerPlay,
          hidden: !block || !OUT.includes(room.data.state),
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
      ]}
    />
  );
};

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
    <WithActions actions={useDetailActions(room)}>
      <RoomForm key={room.updatedAt.toString()} room={room} readOnly={!can('pms.room.manage')} />
    </WithActions>
  );
};

export const RoomDetail = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useOne(contentId)}>{(room) => <RoomDetailOf room={room} />}</Loaded>
);

export const RoomBlocks = ({ contentId }: TRecordSlotProps) => (
  <Loaded query={useOne(contentId)}>{(room) => <RoomBlocksList room={room} />}</Loaded>
);

export const RoomNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => (
  <RoomForm
    defaults={{
      propertyId: stringOf(defaults.propertyId),
      roomTypeId: stringOf(defaults.roomTypeId),
    }}
    onSaved={(room) => onCreated(room.id)}
    onCancel={onCancel}
  />
);
