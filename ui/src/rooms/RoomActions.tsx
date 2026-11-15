import { IconDots } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, DropdownMenu } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useAccess } from '../lib/access.tsx';
import type { Room } from '../lib/api.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

export type RoomView = 'room' | 'block' | 'history';

const STATUSES = [
  ['vacant_clean', 'Mark clean'],
  ['vacant_dirty', 'Mark dirty'],
  ['inspected', 'Mark inspected'],
] as const;

export const RoomActions = ({
  room,
  onOpen,
}: {
  room: Room;
  onOpen: (view: RoomView, room: Room) => void;
}) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const setStatus = useMutation(orpc.room.setStatus.mutationOptions(useAfterChange()));
  const statusable = can('pms.room.status');

  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={<Button variant="ghost" size="icon" aria-label={t('Room actions')} />}
      >
        <IconDots />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end">
        {can('pms.room.manage') && (
          <DropdownMenu.Item onClick={() => onOpen('room', room)}>{t('Edit')}</DropdownMenu.Item>
        )}
        {statusable &&
          room.status !== 'occupied' &&
          STATUSES.filter(([status]) => status !== room.status).map(([status, name]) => (
            <DropdownMenu.Item
              key={status}
              onClick={() => setStatus.mutate({ id: room.id, status })}
            >
              {t(name)}
            </DropdownMenu.Item>
          ))}
        {statusable && (
          <DropdownMenu.Item onClick={() => onOpen('block', room)}>
            {t('Take out of order or service')}
          </DropdownMenu.Item>
        )}
        <DropdownMenu.Item onClick={() => onOpen('history', room)}>
          {t('History')}
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};
