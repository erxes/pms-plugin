import { useQuery } from '@tanstack/react-query';
import { memberQueries } from '@erxes/core-contract/client';
import { memberName, Skeleton, useMembersById } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { orpc } from '~/orpc.ts';
import { reportAmount } from '@/reports/utils/reportAmount.ts';
import type { Column } from '@/reports/types/table.ts';
import { DataList } from './DataList.tsx';
import { Count } from './ReportTables.tsx';

type Row = Outputs['report']['staff']['members'][number];

const columnsOf = (currency: string, nameOf: (id: string) => string): Column<Row>[] => {
  const count = (pick: (row: Row) => number) => (row: Row) => <Count value={pick(row)} />;

  return [
    {
      header: 'Member',
      csv: (row) => nameOf(row.memberId),
      size: 200,
      cell: (row) => <MemberName id={row.memberId} plain />,
    },
    {
      header: 'Check-ins',
      align: 'end',
      csv: (row) => row.checkIns,
      cell: count((row) => row.checkIns),
    },
    {
      header: 'Check-outs',
      align: 'end',
      csv: (row) => row.checkOuts,
      cell: count((row) => row.checkOuts),
    },
    {
      header: 'Payments',
      align: 'end',
      csv: (row) => row.payments,
      cell: count((row) => row.payments),
    },
    {
      header: 'Money taken',
      csv: (row) => reportAmount(row.taken, currency),
      align: 'end',
      size: 140,
      cell: (row) => <Money amount={row.taken} currency={currency} />,
    },
    {
      header: 'Rooms cleaned',
      align: 'end',
      csv: (row) => row.cleaned,
      cell: count((row) => row.cleaned),
    },
    {
      header: 'Repairs done',
      align: 'end',
      csv: (row) => row.repaired,
      cell: count((row) => row.repaired),
    },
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

  const members = useMembersById(
    report.data?.members.map((row) => row.memberId) ?? [],
    memberQueries,
  );

  const nameOf = (id: string) => {
    const member = members.get(id);

    return member ? memberName(member) : id;
  };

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
      columns={columnsOf(report.data.currency, nameOf)}
      exportName={`staff-${input.from}-${input.to}`}
      currency={report.data.currency}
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
