import { IconReceipt2 } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { Section } from '~/components/Section.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Inputs, Outputs } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';
import { reportAmount } from '@/reports/utils/reportAmount.ts';
import type { Column } from '@/reports/types/table.ts';
import { DataList } from './DataList.tsx';

type Row = Outputs['report']['categorySales']['categories'][number];

/** A row's name: its product category, or what its charges are when they have none. */
const useRowName = () => {
  const { t } = useTranslation('pms');

  const kinds: Record<NonNullable<Row['kind']>, string> = {
    room: t('Room nights'),
    fee: t('Fees'),
    discount: t('Discounts'),
    adjustment: t('Adjustments'),
    service: t('No category'),
  };

  return (row: Row) => row.name ?? (row.kind ? kinds[row.kind] : t('No category'));
};

const columnsOf = (currency: string, nameOf: (row: Row) => string): Column<Row>[] => [
  {
    header: 'Category',
    csv: nameOf,
    size: 200,
    cell: nameOf,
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
  const nameOf = useRowName();
  const report = useQuery(orpc.report.categorySales.queryOptions({ input }));
  const { data } = report;

  return (
    <Section title={t('Sales by product category')}>
      <ErrorText error={report.error} />
      {report.isPending && <Skeleton className="h-24" />}
      {data && (
        <DataList
          rows={data.categories}
          columns={columnsOf(data.currency, nameOf)}
          exportName="category-sales"
          exportPeriod={input}
          currency={data.currency}
          exportLabel={t('Sales by product category')}
          empty={{
            icon: IconReceipt2,
            title: t('No sales in this period'),
            hint: t('Posted charges appear on their service date.'),
          }}
          rowKey={(row) => row.categoryId ?? row.kind ?? 'none'}
        />
      )}
    </Section>
  );
};
