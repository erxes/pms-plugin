import { IconDiscount, IconReceiptOff, IconTrash } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { YesNo } from '~/components/Cells.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { Section, withCount } from '~/components/Section.tsx';
import type { Outputs } from '~/lib/api.ts';
import { useMemberNames } from '~/lib/members.ts';
import { useMoneyText } from '~/lib/money.ts';
import { orpc } from '~/orpc.ts';
import type { Column } from '@/reports/types/table.ts';
import { DataList } from './DataList.tsx';
import { columnsFor } from './ReportColumns.tsx';
import type { RestaurantInput } from './RestaurantReport.tsx';

type Voids = Outputs['report']['restaurantVoids'];

type Discount = Voids['discounts'][number];

/** What a discount was set to: a percent of the check, or an amount off it. */
const discountValue = (row: Discount, money: (amount: number) => string) =>
  row.kind === 'percent' ? `${row.value}%` : money(row.value);

const sentColumn: Column<Voids['removedLines'][number]> = {
  header: 'Sent to the kitchen',
  size: 120,
  csv: (row) => (row.sent ? 1 : 0),
  cell: (row) => <YesNo value={row.sent} />,
};

/** One list's rows and what each needs: the period, the currency and members' names. */
type Part<Row> = {
  rows: Row[];
  input: RestaurantInput;
  currency: string;
  who: (id: string | null) => string | null;
};

/** The checks voided, with who voided each and why. */
const VoidedChecks = ({ rows, input, currency, who }: Part<Voids['voidedChecks'][number]>) => {
  const { t } = useTranslation('pms');
  const voided = columnsFor<Voids['voidedChecks'][number]>();
  const period = { exportPeriod: input, currency };

  return (
    <Section title={withCount(t('Voided checks'), rows.length)}>
      <DataList
        rows={rows}
        columns={[
          voided.text('Check', (row) => row.number, 110),
          voided.text('Outlet', (row) => row.outletName, 160),
          voided.time('Voided at', (row) => row.closedAt, input.propertyId),
          voided.text('Voided by', (row) => who(row.memberId)),
          voided.text('Void reason', (row) => row.reason, 220),
          voided.money('Amount', (row) => row.amount, currency),
        ]}
        exportName="restaurant-voided-checks"
        exportLabel={t('Voided checks')}
        {...period}
        empty={{
          icon: IconReceiptOff,
          title: t('restaurant-report-no-voids', 'No check was voided'),
          hint: t(
            'restaurant-report-no-voids-hint',
            'A voided check shows here with who voided it and why.',
          ),
        }}
        rowKey={(row) => row.checkId}
      />
    </Section>
  );
};

/** The discounts given on closed checks. */
const Discounts = ({ rows, input, currency, who }: Part<Discount>) => {
  const { t } = useTranslation('pms');
  const moneyText = useMoneyText();
  const money = (amount: number) => moneyText(amount, currency);
  const discounted = columnsFor<Discount>();
  const period = { exportPeriod: input, currency };

  return (
    <Section title={withCount(t('Discounts'), rows.length)}>
      <DataList
        rows={rows}
        columns={[
          discounted.text('Check', (row) => row.number, 110),
          discounted.text('Outlet', (row) => row.outletName, 160),
          discounted.time('Given at', (row) => row.at, input.propertyId),
          discounted.text('Given by', (row) => who(row.memberId)),
          discounted.text('Discount', (row) => discountValue(row, money), 100),
          discounted.text('Reason', (row) => row.reason, 220),
          discounted.money('Amount', (row) => row.amount, currency),
        ]}
        exportName="restaurant-discounts"
        exportLabel={t('Discounts')}
        {...period}
        empty={{
          icon: IconDiscount,
          title: t('restaurant-report-no-discounts', 'No discount was given'),
          hint: t(
            'restaurant-report-no-discounts-hint',
            'A discount on a closed check shows here with who gave it.',
          ),
        }}
        rowKey={(row) => row.checkId}
      />
    </Section>
  );
};

/** The lines taken off a check after they were added. */
const RemovedLines = ({ rows, input, currency, who }: Part<Voids['removedLines'][number]>) => {
  const { t } = useTranslation('pms');
  const removed = columnsFor<Voids['removedLines'][number]>();
  const period = { exportPeriod: input, currency };

  return (
    <Section title={withCount(t('Removed lines'), rows.length)}>
      <DataList
        rows={rows}
        columns={[
          removed.text('Check', (row) => row.number, 110),
          removed.text('Name', (row) => row.name, 180),
          removed.count('Quantity', (row) => row.quantity),
          sentColumn,
          removed.time('Removed at', (row) => row.at, input.propertyId),
          removed.text('Removed by', (row) => who(row.memberId)),
          removed.text('Reason', (row) => row.reason, 220),
          removed.money('Amount', (row) => row.amount, currency),
        ]}
        exportName="restaurant-removed-lines"
        exportLabel={t('Removed lines')}
        {...period}
        empty={{
          icon: IconTrash,
          title: t('restaurant-report-no-removed', 'No line was removed'),
          hint: t(
            'restaurant-report-no-removed-hint',
            'A dish taken off a check after it was added shows here.',
          ),
        }}
        rowKey={(row) => `${row.checkId}:${row.name}:${row.at.toISOString()}`}
      />
    </Section>
  );
};

/**
 * What came off the checks over the period: voided checks, discounts and lines removed after
 * they were added, each with who did it, when and why. A manager reads it for leakage.
 */
export const RestaurantVoids = ({
  input,
  currency,
}: {
  input: RestaurantInput;
  currency: string;
}) => {
  const report = useQuery(orpc.report.restaurantVoids.queryOptions({ input }));
  const data = report.data;

  const nameOf = useMemberNames([
    ...(data?.voidedChecks ?? []).flatMap((row) => (row.memberId ? [row.memberId] : [])),
    ...(data?.discounts ?? []).flatMap((row) => (row.memberId ? [row.memberId] : [])),
    ...(data?.removedLines ?? []).map((row) => row.memberId),
  ]);

  if (!data) {
    return report.error ? (
      <ErrorText error={report.error} />
    ) : (
      <Skeleton className="h-24 shrink-0" />
    );
  }

  const part = {
    input,
    currency,
    who: (id: string | null) => (id ? nameOf(id) : null),
  };

  return (
    <>
      <VoidedChecks rows={data.voidedChecks} {...part} />
      <Discounts rows={data.discounts} {...part} />
      <RemovedLines rows={data.removedLines} {...part} />
    </>
  );
};
