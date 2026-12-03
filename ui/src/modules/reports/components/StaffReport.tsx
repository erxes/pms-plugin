import { useQuery } from '@tanstack/react-query';
import { Skeleton } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { orpc } from '~/orpc.ts';
import type { Column } from '@/reports/types/table.ts';
import { DataList } from './DataList.tsx';
import { Count } from './ReportTables.tsx';

type Row = Outputs['report']['staff']['members'][number];

const columnsOf = (currency: string): Column<Row>[] => {
  const count = (pick: (row: Row) => number) => (row: Row) => <Count value={pick(row)} />;

  return [
    { header: 'Member', size: 200, cell: (row) => <MemberName id={row.memberId} plain /> },
    { header: 'Check-ins', align: 'end', cell: count((row) => row.checkIns) },
    { header: 'Check-outs', align: 'end', cell: count((row) => row.checkOuts) },
    { header: 'Payments', align: 'end', cell: count((row) => row.payments) },
    {
      header: 'Money taken',
      align: 'end',
      size: 140,
      cell: (row) => <Money amount={row.taken} currency={currency} />,
    },
    { header: 'Rooms cleaned', align: 'end', cell: count((row) => row.cleaned) },
    { header: 'Repairs done', align: 'end', cell: count((row) => row.repaired) },
  ];
};

/** What each member did over the period, the busiest first. */
export const StaffReport = ({
  input,
}: {
  input: { propertyId: string; from: string; to: string };
}) => {
  const { t } = useTranslation('pms');
  const report = useQuery(orpc.report.staff.queryOptions({ input }));

  if (!report.data) {
    return report.error ? (
      <ErrorText error={report.error} />
    ) : (
      <Skeleton className="h-24 shrink-0" />
    );
  }

  return (
    <DataList
      rows={report.data.members}
      columns={columnsOf(report.data.currency)}
      empty={{
        icon: FIELD_ICONS.member,
        title: t('report-no-staff', 'Nobody worked in this period'),
        hint: t(
          'report-no-staff-hint',
          'Check-ins, check-outs, payments, cleaning and repairs show here by member.',
        ),
      }}
      rowKey={(row) => row.memberId}
      fitHeight
    />
  );
};
