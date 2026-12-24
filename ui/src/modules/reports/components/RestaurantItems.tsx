import { IconToolsKitchen2 } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorText } from '~/components/Page.tsx';
import { Section } from '~/components/Section.tsx';
import type { Outputs } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';
import { sumOf } from '@/reports/utils/totals.ts';
import { DataList } from './DataList.tsx';
import { columnsFor } from './ReportColumns.tsx';
import type { RestaurantInput } from './RestaurantReport.tsx';

type Items = Outputs['report']['restaurantItems'];

/**
 * What the restaurants sold over the period, by menu category and by dish. Each amount is after
 * its check's discount, so the dishes add up to the period's sales.
 */
export const RestaurantItems = ({
  input,
  currency,
}: {
  input: RestaurantInput;
  currency: string;
}) => {
  const { t } = useTranslation('pms');
  const report = useQuery(orpc.report.restaurantItems.queryOptions({ input }));
  const noCategory = t('No category');
  const byCategory = columnsFor<Items['categories'][number]>();
  const byItem = columnsFor<Items['items'][number]>();

  if (!report.data) {
    return report.error ? (
      <ErrorText error={report.error} />
    ) : (
      <Skeleton className="h-24 shrink-0" />
    );
  }

  const { items, categories } = report.data;
  const sold = sumOf(items, (row) => row.amount);

  const empty = {
    icon: IconToolsKitchen2,
    title: t('Nothing sold yet'),
    hint: t('restaurant-top-items-hint', 'The dishes and drinks on closed checks rank here.'),
  };

  return (
    <>
      <Section title={t('Sales by product category')}>
        <DataList
          rows={categories}
          columns={[
            byCategory.text('Category', (row) => row.categoryName ?? noCategory, 200),
            byCategory.count('Quantity', (row) => row.quantity),
            byCategory.money('Sales before tax', (row) => row.amount, currency),
            byCategory.share((row) => row.amount, sold),
          ]}
          exportName="restaurant-categories"
          exportPeriod={input}
          exportLabel={t('Sales by product category')}
          currency={currency}
          empty={empty}
          rowKey={(row) => row.categoryName ?? ''}
        />
      </Section>
      <Section title={t('By dish')}>
        <DataList
          rows={items}
          columns={[
            byItem.text('Name', (row) => row.name, 220),
            byItem.text('Category', (row) => row.categoryName ?? noCategory, 160),
            byItem.count('Quantity', (row) => row.quantity),
            byItem.money('Sales before tax', (row) => row.amount, currency),
            byItem.share((row) => row.amount, sold),
          ]}
          exportName="restaurant-items"
          exportPeriod={input}
          exportLabel={t('By dish')}
          currency={currency}
          empty={empty}
          rowKey={(row) => row.productId}
        />
      </Section>
    </>
  );
};
