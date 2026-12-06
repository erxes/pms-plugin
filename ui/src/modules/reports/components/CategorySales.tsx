import { useQuery } from '@tanstack/react-query';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { Group } from '~/components/Figures.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { orpc } from '~/orpc.ts';
import { reportAmount } from '@/reports/utils/reportAmount.ts';
import type { Column } from '@/reports/types/table.ts';
import { DataList } from './DataList.tsx';

type Row = Outputs['report']['categorySales']['categories'][number];

const columnsOf = (currency: string, uncategorised: string): Column<Row>[] => [
  {
    header: 'Category',
    csv: (row) => row.name ?? uncategorised,
    size: 200,
    cell: (row) => row.name ?? uncategorised,
  },
  {
    header: 'Before tax',
    csv: (row) => reportAmount(row.amount - row.tax, currency),
    align: 'end',
    cell: (row) => <Money amount={row.amount - row.tax} currency={currency} />,
  },
  {
    header: 'Tax',
    csv: (row) => reportAmount(row.tax, currency),
    align: 'end',
    cell: (row) => <Money amount={row.tax} currency={currency} />,
  },
  {
    header: 'Total',
    csv: (row) => reportAmount(row.amount, currency),
    align: 'end',
    cell: (row) => <Money amount={row.amount} currency={currency} />,
  },
];

export const CategorySales = ({ input }: { input: Inputs['report']['categorySales'] }) => {
  const { t } = useTranslation('pms');
  const report = useQuery(orpc.report.categorySales.queryOptions({ input }));
  const { data } = report;

  return (
    <Group title={t('Sales by product category')}>
      <ErrorText error={report.error} />
      {report.isPending && <Skeleton className="h-24" />}
      {data && (
        <DataList
          rows={data.categories}
          columns={columnsOf(data.currency, t('No category'))}
          exportName="category-sales"
          exportPeriod={input}
          currency={data.currency}
          exportLabel={t('Sales by product category')}
          empty={{
            icon: FIELD_ICONS.category,
            title: t('No sales in this period'),
            hint: t('Posted charges appear on their service date.'),
          }}
          rowKey={(row) => row.categoryId ?? 'none'}
        />
      )}
    </Group>
  );
};
