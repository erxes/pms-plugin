import { IconPlus, IconTag } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { RowLink } from '../components/Cells.tsx';
import { type Column, DataList } from '../components/DataList.tsx';
import { type ActiveProperty, ErrorText, ScopedPage } from '../components/Page.tsx';
import { StatusBadge } from '../components/StatusBadge.tsx';
import { useAccess } from '../lib/access.tsx';
import type { RatePlan } from '../lib/api.ts';
import { label } from '../lib/format.ts';
import { orpc } from '../orpc.ts';
import { RatePlanSheet } from './RatePlanSheet.tsx';

const ParentText = ({ plan, names }: { plan: RatePlan; names: Map<string, string> }) => {
  const { t } = useTranslation('pms');

  if (!plan.parentId) return t('Own prices');

  return t('derived-from', 'From {{parent}}, {{adjust}}%', {
    parent: names.get(plan.parentId) ?? '',
    adjust: plan.adjustPercent > 0 ? `+${plan.adjustPercent}` : plan.adjustPercent,
  });
};

const columnsOf = (names: Map<string, string>): Column<RatePlan>[] => [
  { header: 'Rate plan', cell: (row) => <RowLink to={`/pms/rates/${row.id}`}>{row.name}</RowLink> },
  { header: 'Code', cell: (row) => row.code },
  { header: 'Meals', cell: (row) => label(row.mealPlan) },
  { header: 'Prices', cell: (row) => <ParentText plan={row} names={names} /> },
  { header: 'Price rules', cell: (row) => (row.parentId ? '' : row.rates) },
  { header: 'Status', cell: (row) => <StatusBadge status={row.status} /> },
];

const Plans = ({
  property,
  creating,
  onClose,
}: {
  property: ActiveProperty;
  creating: boolean;
  onClose: () => void;
}) => {
  const { t } = useTranslation('pms');
  const plans = useQuery(orpc.ratePlan.list.queryOptions({ input: { propertyId: property.id } }));
  const items = plans.data?.items ?? [];

  return (
    <div className="flex flex-col gap-3 p-4">
      <ErrorText error={plans.error} />
      <DataList
        rows={items}
        rowKey={(row) => row.id}
        columns={columnsOf(new Map(items.map((plan) => [plan.id, plan.name])))}
        empty={plans.isPending ? t('Loading…') : t('No rate plans yet')}
      />
      <RatePlanSheet propertyId={property.id} plans={items} open={creating} onClose={onClose} />
    </div>
  );
};

export const RatesPage = () => {
  const { t } = useTranslation('pms');
  const { can } = useAccess();
  const [creating, setCreating] = useState(false);

  const newPlan = can('pms.rate.manage') && (
    <Button onClick={() => setCreating(true)}>
      <IconPlus />
      {t('New rate plan')}
    </Button>
  );

  return (
    <ScopedPage icon={IconTag} crumbs={[{ label: t('Rates') }]} actions={() => newPlan}>
      {(property) => (
        <Plans property={property} creating={creating} onClose={() => setCreating(false)} />
      )}
    </ScopedPage>
  );
};
