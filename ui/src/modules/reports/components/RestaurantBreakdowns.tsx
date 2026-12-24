import { IconBuildingStore, IconToolsKitchen2 } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { Section, withCount } from '~/components/Section.tsx';
import type { Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useLabel } from '~/lib/format.ts';
import { useMemberNames } from '~/lib/members.ts';
import { sumOf } from '@/reports/utils/totals.ts';
import { DataList } from './DataList.tsx';
import { columnsFor } from './ReportColumns.tsx';
import type { RestaurantInput } from './RestaurantReport.tsx';
import { RestaurantTrend } from './RestaurantTrend.tsx';

type Report = Outputs['report']['restaurant'];

type Payment = Report['payments'][number];

/** What each outlet sold, when the property has more than one. */
const ByOutlet = ({ report, input }: { report: Report; input: RestaurantInput }) => {
  const { t } = useTranslation('pms');
  const col = columnsFor<Report['byOutlet'][number]>();
  const { currency, byOutlet, totals } = report;

  return (
    <Section title={t('By outlet')}>
      <DataList
        rows={byOutlet}
        columns={[
          col.text('Outlet', (row) => row.name, 200),
          col.count('Checks', (row) => row.checks),
          col.count('Covers', (row) => row.covers),
          col.money('Sales before tax', (row) => row.sales, currency),
          col.share((row) => row.sales, totals.sales),
        ]}
        exportName="restaurant-outlets"
        exportPeriod={input}
        exportLabel={t('By outlet')}
        currency={currency}
        empty={{
          icon: IconBuildingStore,
          title: t('No sales in this period'),
          hint: t(
            'restaurant-report-empty-hint',
            'Checks closed or voided at the point of sale on these dates show here.',
          ),
        }}
        rowKey={(row) => row.outletId}
      />
    </Section>
  );
};

/** What each member closed, the busiest first. */
const ByStaff = ({ report, input }: { report: Report; input: RestaurantInput }) => {
  const { t } = useTranslation('pms');
  const col = columnsFor<Report['byStaff'][number]>();
  const { currency, byStaff, totals } = report;
  const nameOf = useMemberNames(byStaff.map((row) => row.memberId));

  return (
    <Section title={t('By member')}>
      <DataList
        rows={byStaff}
        columns={[
          col.text('Member', (row) => nameOf(row.memberId), 200),
          col.count('Checks', (row) => row.checks),
          col.money('Sales before tax', (row) => row.sales, currency),
          col.share((row) => row.sales, totals.sales),
        ]}
        exportName="restaurant-staff"
        exportPeriod={input}
        exportLabel={t('By member')}
        currency={currency}
        empty={{
          icon: FIELD_ICONS.member,
          title: t('restaurant-report-no-staff', 'No member closed a check'),
          hint: t(
            'restaurant-report-no-staff-hint',
            'The member who takes a check to payment shows here.',
          ),
        }}
        rowKey={(row) => row.memberId}
      />
    </Section>
  );
};

/** How the walk-in checks were paid, counted on the day each closed. */
const Payments = ({ report, input }: { report: Report; input: RestaurantInput }) => {
  const { t } = useTranslation('pms');
  const col = columnsFor<Payment>();
  const label = useLabel();
  const { currency, payments } = report;
  const methodOf = (row: Payment) => (row.method === 'invoice' ? t('QR code') : label(row.method));
  const taken = sumOf(payments, (row) => row.amount);
  const refunded = sumOf(payments, (row) => row.refunded);

  return (
    <Section
      title={t('Money taken')}
      description={t(
        'restaurant-report-payments-hint',
        'Paid at the tills, less refunds, on the day the check closed. Checks charged to rooms are paid on the folio.',
      )}
    >
      <DataList
        rows={payments}
        total={{ method: 'cash', amount: taken, refunded }}
        columns={[
          col.text('Method', methodOf, 200),
          col.money('Amount', (row) => row.amount, currency),
          col.money('Refunded', (row) => row.refunded, currency),
          col.share((row) => row.amount, taken),
        ]}
        exportName="restaurant-payments"
        exportPeriod={input}
        exportLabel={t('Money taken')}
        currency={currency}
        empty={{
          icon: FIELD_ICONS.paymentMethod,
          title: t('report-no-payments', 'No payments in this period'),
          hint: t('report-no-payments-hint', 'Payments recorded on these dates show here.'),
        }}
        rowKey={(row) => row.method}
      />
    </Section>
  );
};

/** The checks put on a guest's room, so the front desk can match them to the folios. */
const RoomCharges = ({ report, input }: { report: Report; input: RestaurantInput }) => {
  const { t } = useTranslation('pms');
  const col = columnsFor<Report['roomCharges'][number]>();
  const { currency, roomCharges } = report;

  return (
    <Section title={withCount(t('Charged to rooms'), roomCharges.length)}>
      <DataList
        rows={roomCharges}
        columns={[
          col.text('Check', (row) => row.number, 120),
          col.time('Closed at', (row) => row.closedAt, input.propertyId),
          col.text('Reservation', (row) => row.reservationNumber, 140),
          col.money('Amount', (row) => row.amount, currency),
        ]}
        exportName="restaurant-room-charges"
        exportPeriod={input}
        exportLabel={t('Charged to rooms')}
        currency={currency}
        empty={{
          icon: IconToolsKitchen2,
          title: t('restaurant-report-no-room-charges', 'Nothing was charged to a room'),
          hint: t(
            'restaurant-report-no-room-charges-hint',
            'Checks a guest signs to their room show here.',
          ),
        }}
        rowKey={(row) => row.checkId}
      />
    </Section>
  );
};

/** The period by day, outlet, member, way of paying and room charge. */
export const RestaurantBreakdowns = ({
  report,
  input,
}: {
  report: Report;
  input: RestaurantInput;
}) => {
  const { t } = useTranslation('pms');

  return (
    <>
      <Section title={t('Sales by day')}>
        <RestaurantTrend days={report.byDay} currency={report.currency} />
      </Section>
      {report.byOutlet.length > 1 && <ByOutlet report={report} input={input} />}
      <div className="grid items-start gap-4 @4xl:grid-cols-2">
        <ByStaff report={report} input={input} />
        <Payments report={report} input={input} />
      </div>
      <RoomCharges report={report} input={input} />
    </>
  );
};
