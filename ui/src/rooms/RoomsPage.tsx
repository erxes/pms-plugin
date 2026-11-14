import { IconBed, IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { YesNo } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { type ActiveProperty, ErrorText, ScopedPage, Section } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Room } from '../lib/api.ts';
import { orpc } from '../orpc.ts';
import { Blocks } from './Blocks.tsx';
import { BlockSheet } from './BlockSheet.tsx';
import { RoomActions, type RoomView } from './RoomActions.tsx';
import { RoomHistory } from './RoomHistory.tsx';
import { RoomSheet } from './RoomSheet.tsx';

interface Opened {
  view: RoomView;
  room?: Room;
}

type Open = (view: RoomView, room?: Room) => void;

const columnsOf = (typeNames: Map<string, string>, open: Open): Column<Room>[] => [
  { header: 'Room', cell: (row) => <span className="font-medium">{row.number}</span> },
  { header: 'Type', cell: (row) => typeNames.get(row.roomTypeId) ?? '' },
  {
    header: 'Building / floor',
    cell: (row) => [row.building, row.floor].filter(Boolean).join(' / '),
  },
  { header: 'State', cell: (row) => <StatusBadge status={row.state} /> },
  { header: 'Sellable', cell: (row) => <YesNo value={row.sellable} /> },
  { header: ' ', cell: (row) => <RoomActions room={row} onOpen={open} /> },
];

const Rooms = ({
  property,
  opened,
  open,
  close,
}: {
  property: ActiveProperty;
  opened: Opened | null;
  open: Open;
  close: () => void;
}) => {
  const { t } = useTranslation('pms');
  const input = { propertyId: property.id };
  const rooms = useQuery(orpc.room.list.queryOptions({ input }));
  const roomTypes = useQuery(orpc.roomType.list.queryOptions({ input }));
  const types = roomTypes.data?.items ?? [];
  const typeNames = new Map(types.map((type) => [type.id, type.name]));

  return (
    <div className="flex flex-col gap-6 p-4">
      <Section title={t('Rooms')}>
        <ErrorText error={rooms.error ?? roomTypes.error} />
        <DataList
          rows={rooms.data?.items ?? []}
          rowKey={(row) => row.id}
          columns={columnsOf(typeNames, open)}
          empty={rooms.isPending ? t('Loading…') : t('No rooms yet')}
        />
      </Section>
      <Blocks propertyId={property.id} />
      <RoomSheet
        propertyId={property.id}
        room={opened?.room}
        roomTypes={types}
        open={opened?.view === 'room'}
        onClose={close}
      />
      <BlockSheet room={opened?.room} open={opened?.view === 'block'} onClose={close} />
      <RoomHistory room={opened?.room} open={opened?.view === 'history'} onClose={close} />
    </div>
  );
};

export const RoomsPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const [opened, setOpened] = useState<Opened | null>(null);
  const open: Open = (view, room) => setOpened({ view, room });

  const newRoom = can('pms.room.manage') && (
    <Button onClick={() => open('room')}>
      <IconPlus />
      {t('New room')}
    </Button>
  );

  return (
    <ScopedPage icon={IconBed} crumbs={[{ label: t('Rooms') }]} actions={() => newRoom}>
      {(property) => (
        <Rooms property={property} opened={opened} open={open} close={() => setOpened(null)} />
      )}
    </ScopedPage>
  );
};
