import { IconArmchair } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { NOT_AVAILABLE } from '~/components/Cells.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { Section } from '~/components/Section.tsx';
import type { Outputs } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';
import type { Column } from '@/reports/types/table.ts';
import { DataList } from './DataList.tsx';
import { columnsFor } from './ReportColumns.tsx';
import type { RestaurantInput } from './RestaurantReport.tsx';

type Row = Outputs['report']['restaurantTables']['tables'][number];

/** How long a table's checks stayed open on average; a table with no checks shows a dash. */
const TurnCell = ({ row }: { row: Row }) => {
  const { t } = useTranslation('pms');

  return row.checks ? t('{{count}} min', { count: row.turnMinutes }) : NOT_AVAILABLE;
};

const turnColumn: Column<Row> = {
  header: 'Average time at the table',
  align: 'end',
  size: 140,
  csv: (row) => (row.checks ? row.turnMinutes : null),
  cell: (row) => <TurnCell row={row} />,
};

/** Each table's checks, guests, time at the table and sales over the period, the busiest first. */
export const RestaurantTables = ({
  input,
  currency,
}: {
  input: RestaurantInput;
  currency: string;
}) => {
  const { t } = useTranslation('pms');
  const col = columnsFor<Row>();
  const report = useQuery(orpc.report.restaurantTables.queryOptions({ input }));

  if (!report.data) {
    return report.error ? (
      <ErrorText error={report.error} />
    ) : (
      <Skeleton className="h-24 shrink-0" />
    );
  }

  return (
    <Section title={t('By table')}>
      <DataList
        rows={report.data.tables}
        columns={[
          col.text('Table', (row) => row.name, 120),
          col.text('Outlet', (row) => row.outletName, 180),
          col.count('Seats', (row) => row.seats),
          col.count('Checks', (row) => row.checks),
          col.count('Covers', (row) => row.covers),
          turnColumn,
          col.money('Sales before tax', (row) => row.sales, currency),
        ]}
        exportName="restaurant-tables"
        exportPeriod={input}
        exportLabel={t('By table')}
        currency={currency}
        empty={{
          icon: IconArmchair,
          title: t('restaurant-report-no-tables', 'No tables yet'),
          hint: t(
            'restaurant-report-no-tables-hint',
            'Tables added to an outlet’s floor plan show here with their checks.',
          ),
        }}
        rowKey={(row) => row.tableId}
      />
    </Section>
  );
};
