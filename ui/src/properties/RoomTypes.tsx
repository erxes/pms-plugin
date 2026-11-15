import { IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowButton } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { ErrorText, Section } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { RoomType } from '../lib/api.ts';
import { orpc } from '../orpc.ts';
import { RoomTypeSheet } from './RoomTypeSheet.tsx';

const columnsOf = (edit: ((roomType: RoomType) => void) | null): Column<RoomType>[] => [
  {
    header: 'Room type',
    cell: (row) => (edit ? <RowButton onClick={() => edit(row)}>{row.name}</RowButton> : row.name),
  },
  { header: 'Code', cell: (row) => row.code },
  { header: 'Occupancy', cell: (row) => `${row.baseOccupancy} / ${row.maxOccupancy}` },
  { header: 'Adults / children', cell: (row) => `${row.maxAdults} / ${row.maxChildren}` },
  { header: 'Beds', cell: (row) => row.bedConfiguration },
  { header: 'Sellable rooms', cell: (row) => row.rooms },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
];

export const RoomTypes = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const [editing, setEditing] = useState<RoomType | 'new' | null>(null);
  const roomTypes = useQuery(orpc.roomType.list.queryOptions({ input: { propertyId } }));
  const manage = can('pms.property.manage');

  return (
    <Section
      title={t('Room types')}
      actions={
        manage && (
          <Button variant="outline" size="sm" onClick={() => setEditing('new')}>
            <IconPlus />
            {t('New room type')}
          </Button>
        )
      }
    >
      <ErrorText error={roomTypes.error} />
      <DataList
        rows={roomTypes.data?.items ?? []}
        rowKey={(row) => row.id}
        columns={columnsOf(manage ? setEditing : null)}
        empty={roomTypes.isPending ? t('Loading…') : t('No room types yet')}
      />
      <RoomTypeSheet
        propertyId={propertyId}
        roomType={editing === 'new' || editing === null ? undefined : editing}
        open={editing !== null}
        onClose={() => setEditing(null)}
      />
    </Section>
  );
};
