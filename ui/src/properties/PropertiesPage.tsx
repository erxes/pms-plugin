import { IconBuilding, IconPlus } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowLink } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { ErrorText, Page } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { Outputs } from '../lib/api.ts';
import { label } from '../lib/format.ts';
import { orpc } from '../orpc.ts';
import { PropertySheet } from './PropertySheet.tsx';

type Listed = Outputs['property']['list']['items'][number];

const COLUMNS: Column<Listed>[] = [
  {
    header: 'Property',
    cell: (row) => <RowLink to={`/pms/properties/${row.id}`}>{row.name}</RowLink>,
  },
  { header: 'Code', cell: (row) => row.code },
  { header: 'Type', cell: (row) => label(row.type) },
  { header: 'City', cell: (row) => row.city },
  { header: 'Rooms', cell: (row) => `${row.sellableRooms} / ${row.rooms}` },
  { header: 'Currency', cell: (row) => row.currency },
  { header: 'Time zone', cell: (row) => row.timezone },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
];

export const PropertiesPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const [creating, setCreating] = useState(false);
  const properties = useQuery(orpc.property.list.queryOptions());

  return (
    <Page
      icon={IconBuilding}
      crumbs={[{ label: t('Properties') }]}
      actions={
        can('pms.property.manage') && (
          <Button onClick={() => setCreating(true)}>
            <IconPlus />
            {t('New property')}
          </Button>
        )
      }
    >
      <div className="flex flex-col gap-3 p-4">
        <ErrorText error={properties.error} />
        <DataList
          rows={properties.data?.items ?? []}
          rowKey={(row) => row.id}
          columns={COLUMNS}
          empty={properties.isPending ? t('Loading…') : t('No properties yet')}
        />
      </div>
      <PropertySheet open={creating} onClose={() => setCreating(false)} />
    </Page>
  );
};
