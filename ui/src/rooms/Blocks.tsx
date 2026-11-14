import { useMutation, useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DayText } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { ErrorText, Section } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Outputs } from '../lib/api.ts';
import { useAfterChange } from '../lib/mutate.ts';
import { orpc } from '../orpc.ts';

type Block = Outputs['room']['blocks']['items'][number];

const ReleaseButton = ({ block }: { block: Block }) => {
  const { t } = useTranslation('pms');
  const release = useMutation(orpc.room.unblock.mutationOptions(useAfterChange()));

  return (
    <Button
      variant="outline"
      size="sm"
      disabled={release.isPending}
      onClick={() => release.mutate({ id: block.id })}
    >
      {t('Release')}
    </Button>
  );
};

const UntilText = ({ value }: { value: string | null }) => {
  const { t } = useTranslation('pms');

  return value ? <DayText value={value} /> : t('Until released');
};

const columnsOf = (manage: boolean): Column<Block>[] => [
  { header: 'Room', cell: (row) => row.roomNumber },
  { header: 'Kind', cell: (row) => <StatusBadge status={row.kind} /> },
  { header: 'From', cell: (row) => <DayText value={row.fromDate} /> },
  { header: 'Until', cell: (row) => <UntilText value={row.toDate} /> },
  { header: 'Reason', cell: (row) => row.reason },
  ...(manage ? [{ header: ' ', cell: (row: Block) => <ReleaseButton block={row} /> }] : []),
];

export const Blocks = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const blocks = useQuery(orpc.room.blocks.queryOptions({ input: { propertyId, open: true } }));

  return (
    <Section title={t('Rooms out of order or service')}>
      <ErrorText error={blocks.error} />
      <DataList
        rows={blocks.data?.items ?? []}
        rowKey={(row) => row.id}
        columns={columnsOf(can('pms.room.status'))}
        empty={blocks.isPending ? t('Loading…') : t('Every room is in service')}
      />
    </Section>
  );
};
