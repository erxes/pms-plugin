import { useQuery } from '@tanstack/react-query';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { Figure, FigureGrid } from '~/components/Figures.tsx';
import { Section } from '~/components/Section.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useLabel } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { reportAmount } from '@/reports/utils/reportAmount.ts';
import type { Column } from '@/reports/types/table.ts';
import { sumOf } from '@/reports/utils/totals.ts';
import { CategorySales } from './CategorySales.tsx';
import { DataList, shareColumn } from './DataList.tsx';
import { roomTypeColumnsOf, roomTypeTotal } from './ForecastReport.tsx';
import { ReportDownload } from './ReportDownload.tsx';
import { Count } from './ReportTables.tsx';

type Sales = Outputs['report']['sales'];

type Input = { propertyId: string; from: string; to: string };

const Stays = ({ stays, input }: { stays: Sales['stays']; input: Input }) => {
  const { t } = useTranslation('pms');

  return (
    <Section title={t('Arrivals')}>
      <div className="flex shrink-0 justify-end px-3 py-2">
        <ReportDownload
          name="arrivals"
          period={input}
          label={t('Arrivals')}
          rows={() => [
            [
              t('Arrivals'),
              t('Average stay'),
              t('Nights'),
              t('Returning guests'),
              t('New guests'),
              t('Without a guest record'),
            ],
            [
              stays.arrivals,
              stays.averageNights,
              stays.nights,
              stays.returning,
              stays.new,
              stays.walkIns,
            ],
          ]}
        />
      </div>
      <FigureGrid className="grid-cols-2 @3xl:grid-cols-5">
        <Figure label={t('Arrivals')} value={<Count value={stays.arrivals} />} />
        <Figure
          label={t('Average stay')}
          value={
            stays.averageNights === null
              ? '—'
              : t('nights-count', { defaultValue: '{{count}} nights', count: stays.averageNights })
          }
          hint={t('nights-booked', {
            defaultValue: '{{count}} nights booked',
            count: stays.nights,
          })}
        />
        <Figure label={t('Returning guests')} value={<Count value={stays.returning} />} />
        <Figure label={t('New guests')} value={<Count value={stays.new} />} />
        <Figure label={t('Without a guest record')} value={<Count value={stays.walkIns} />} />
      </FigureGrid>
    </Section>
  );
};

const LabelCell = ({ value }: { value: string }) => useLabel()(value);

/** A method's payments; the total row's method is `total`. */
type Payment = Omit<Sales['payments'][number], 'method'> & { method: string };

const paymentColumnsOf = (
  currency: string,
  label: (value: string) => string,
  taken: number,
): Column<Payment>[] => [
  {
    header: 'Method',
    csv: (row) => label(row.method),
    size: 200,
    cell: (row) => <LabelCell value={row.method} />,
  },
  {
    header: 'Payments',
    csv: (row) => row.payments,
    align: 'end',
    cell: (row) => <Count value={row.payments} />,
  },
  {
    header: 'Amount',
    csv: (row) => reportAmount(row.amount, currency),
    align: 'end',
    size: 160,
    cell: (row) => <Money amount={row.amount} currency={currency} />,
  },
  shareColumn((row) => row.amount, taken),
];

/**
 * What the period sold: its arrivals and their stays, each room type, and the money taken by
 * method.
 */
export const SalesReport = ({ input }: { input: Input }) => {
  const { t } = useTranslation('pms');
  const label = useLabel();
  const report = useQuery(orpc.report.sales.queryOptions({ input }));

  if (!report.data) {
    return report.error ? (
      <ErrorText error={report.error} />
    ) : (
      <Skeleton className="h-24 shrink-0" />
    );
  }

  const { currency, roomTypes, payments } = report.data;
  const roomTotal = roomTypeTotal(roomTypes);

  const paid: Payment = {
    method: 'total',
    payments: sumOf(payments, (row) => row.payments),
    amount: sumOf(payments, (row) => row.amount),
  };

  return (
    <div className="flex flex-col gap-4">
      <Stays stays={report.data.stays} input={input} />
      <Section title={t('By room type')}>
        <DataList
          rows={roomTypes}
          total={roomTotal}
          columns={roomTypeColumnsOf(currency, roomTotal.roomRevenue)}
          exportName="sales-room-types"
          exportPeriod={input}
          currency={currency}
          exportLabel={t('By room type')}
          empty={{
            icon: FIELD_ICONS.room,
            title: t('forecast-no-rooms', 'No sellable rooms yet'),
            hint: t('forecast-no-rooms-hint', 'Add rooms to a room type to forecast them.'),
          }}
          rowKey={(row) => row.roomTypeId}
        />
      </Section>
      <CategorySales input={input} />
      <Section title={t('Money taken')}>
        <DataList
          rows={payments}
          total={paid}
          columns={paymentColumnsOf(currency, label, paid.amount)}
          exportName="sales-payments"
          exportPeriod={input}
          currency={currency}
          exportLabel={t('Money taken')}
          empty={{
            icon: FIELD_ICONS.paymentMethod,
            title: t('report-no-payments', 'No payments in this period'),
            hint: t('report-no-payments-hint', 'Payments recorded on these dates show here.'),
          }}
          rowKey={(row) => row.method}
        />
      </Section>
    </div>
  );
};
