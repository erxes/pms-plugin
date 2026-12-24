import { IconReceipt2 } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Skeleton } from 'erxes-ui';
import { AreaEmpty } from '~/components/Blank.tsx';
import { useTranslation } from 'react-i18next';
import { Money, NOT_AVAILABLE } from '~/components/Cells.tsx';
import { Figure, FigureGrid } from '~/components/Figures.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { Section } from '~/components/Section.tsx';
import type { Outputs } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';
import { reportAmount } from '@/reports/utils/reportAmount.ts';
import { ReportDownload } from './ReportDownload.tsx';
import { Count } from './ReportTables.tsx';
import { RestaurantBreakdowns } from './RestaurantBreakdowns.tsx';
import { RestaurantItems } from './RestaurantItems.tsx';
import { RestaurantTables } from './RestaurantTables.tsx';
import { RestaurantVoids } from './RestaurantVoids.tsx';

type Report = Outputs['report']['restaurant'];

export type RestaurantInput = { propertyId: string; from: string; to: string; outletId?: string };

const per = (amount: number, count: number) => (count ? Math.round(amount / count) : 0);

/** The period's figures as one CSV row, with their headings. */
const TotalsDownload = ({ report, input }: { report: Report; input: RestaurantInput }) => {
  const { t } = useTranslation('pms');
  const { currency, totals } = report;

  return (
    <ReportDownload
      name="restaurant"
      period={input}
      label={t('restaurant-report-totals', 'The period in numbers')}
      rows={() => [
        [
          t('Sales before tax'),
          t('Tax'),
          t('Discounts'),
          t('Closed checks'),
          t('Average check'),
          t('Covers'),
          t('Per guest'),
          t('Average time at the table'),
          t('Charged to rooms'),
          t('Voided checks'),
          t('Voided amount'),
          t('Currency'),
        ],
        [
          reportAmount(totals.sales, currency),
          reportAmount(totals.tax, currency),
          reportAmount(totals.discounts, currency),
          totals.checks,
          reportAmount(per(totals.sales, totals.checks), currency),
          totals.covers,
          reportAmount(per(totals.coveredSales, totals.covers), currency),
          totals.turnMinutes,
          reportAmount(totals.toRooms, currency),
          totals.voided,
          reportAmount(totals.voidedAmount, currency),
          currency,
        ],
      ]}
    />
  );
};

/** The period's restaurant figures: what sold, to how many guests, how fast, and what was voided. */
const Totals = ({ report, input }: { report: Report; input: RestaurantInput }) => {
  const { t } = useTranslation('pms');
  const { currency, totals } = report;
  const money = (amount: number) => <Money amount={amount} currency={currency} />;
  const average = per(totals.sales, totals.checks);
  // Room service and quick checks count no guests, so only checks that did divide the spend.
  const perGuest = per(totals.coveredSales, totals.covers);

  return (
    <Section
      title={t('restaurant-report-totals', 'The period in numbers')}
      actions={<TotalsDownload report={report} input={input} />}
    >
      <FigureGrid className="grid-cols-2 @3xl:grid-cols-4">
        <Figure
          label={t('Sales before tax')}
          value={money(totals.sales)}
          hint={
            <>
              {`${t('Tax')} `}
              {money(totals.tax)}
            </>
          }
        />
        <Figure
          label={t('Closed checks')}
          value={<Count value={totals.checks} />}
          hint={
            <>
              {`${t('Average check')} `}
              {money(average)}
            </>
          }
        />
        <Figure
          label={t('Covers')}
          value={<Count value={totals.covers} />}
          hint={
            <>
              {`${t('Per guest')} `}
              {money(perGuest)}
            </>
          }
        />
        <Figure
          label={t('Average time at the table')}
          value={
            totals.turnMinutes === null
              ? NOT_AVAILABLE
              : t('{{count}} min', { count: totals.turnMinutes })
          }
        />
        <Figure label={t('Discounts')} value={money(totals.discounts)} />
        <Figure label={t('Charged to rooms')} value={money(totals.toRooms)} />
        <Figure
          label={t('Voided checks')}
          value={<Count value={totals.voided} />}
          tone={totals.voided ? 'warning' : 'default'}
          hint={money(totals.voidedAmount)}
        />
      </FigureGrid>
    </Section>
  );
};

/**
 * The restaurants over the period, at one outlet or all: the figures, then each day, outlet,
 * member and way of paying, what sold, the tables, and what was voided or discounted. An outlet
 * the property does not have, as after switching property, counts every outlet.
 */
export const RestaurantReport = ({
  propertyId,
  from,
  to,
  outletId,
}: {
  propertyId: string;
  from: string;
  to: string;
  outletId: string | null;
}) => {
  const { t } = useTranslation('pms');
  const outlets = useQuery(orpc.outlet.list.queryOptions({ input: { propertyId } }));
  const outlet = outlets.data?.find((one) => one.id === outletId)?.id;
  const input: RestaurantInput = { propertyId, from, to, ...(outlet ? { outletId: outlet } : {}) };

  const report = useQuery({
    ...orpc.report.restaurant.queryOptions({ input }),
    enabled: outlets.isSuccess,
  });

  if (!report.data) {
    const failed = outlets.error ?? report.error;

    return failed ? <ErrorText error={failed} /> : <Skeleton className="h-24 shrink-0" />;
  }

  const { totals } = report.data;

  if (!totals.checks && !totals.voided) {
    return (
      <AreaEmpty
        icon={IconReceipt2}
        title={t('No sales in this period')}
        hint={t(
          'restaurant-report-empty-hint',
          'Checks closed or voided at the point of sale on these dates show here.',
        )}
        className="min-h-64"
      />
    );
  }

  return (
    <div className="flex flex-col gap-4">
      <Totals report={report.data} input={input} />
      <RestaurantBreakdowns report={report.data} input={input} />
      <RestaurantItems input={input} currency={report.data.currency} />
      <RestaurantTables input={input} currency={report.data.currency} />
      <RestaurantVoids input={input} currency={report.data.currency} />
    </div>
  );
};
