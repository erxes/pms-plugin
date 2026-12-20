import { IconChevronDown, IconChevronRight } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, Skeleton, useFormat } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Money } from '~/components/Cells.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { orpc } from '~/orpc.ts';
import { DataList } from '@/reports/components/DataList.tsx';
import { DayShifts } from '@/reports/components/DayShifts.tsx';
import { reportAmount } from '@/reports/utils/reportAmount.ts';
import type { Column } from '@/reports/types/table.ts';
import { useShiftsOn } from '@/shifts/hooks/useShift.ts';

type Row = Outputs['day']['list']['days'][number];

const Count = ({ value }: { value: number }) => useFormat().number(value);

const Day = ({ day }: { day: string }) => useFormat().date(`${day}T00:00:00`);

/** With cash shifts on, a day opens its shifts under the table, and a second press closes them. */
const DayToggle = ({
  day,
  open,
  onToggle,
}: {
  day: string;
  open: boolean;
  onToggle: (day: string) => void;
}) => (
  <Button variant="ghost" size="sm" aria-expanded={open} onClick={() => onToggle(day)}>
    {open ? <IconChevronDown aria-hidden /> : <IconChevronRight aria-hidden />}
    <Day day={day} />
  </Button>
);

/** Who closed the day, the hourly close when nobody did, and why it was reopened if it was. */
const ClosedBy = ({ row }: { row: Row }) => {
  const { t } = useTranslation('pms');

  if (row.reopenedAt) {
    return (
      <span className="text-muted-foreground">
        {t('Reopened')}: {row.reopenReason}
      </span>
    );
  }

  return row.closedBy ? <MemberName id={row.closedBy} short /> : t('Automatic');
};

const columnsOf = (currency: string, dayCell: (row: Row) => ReactNode): Column<Row>[] => {
  const money = (pick: (row: Row) => number) => (row: Row) => (
    <Money amount={pick(row)} currency={currency} />
  );

  const count = (pick: (row: Row) => number) => (row: Row) => <Count value={pick(row)} />;

  return [
    { header: 'Day', csv: (row) => row.day, size: 132, cell: dayCell },
    {
      header: 'Sold',
      align: 'end',
      size: 80,
      csv: (row) => row.sold,
      cell: count((row) => row.sold),
    },
    {
      header: 'Overstays',
      align: 'end',
      size: 112,
      csv: (row) => row.overstays,
      cell: count((row) => row.overstays),
    },
    {
      header: 'Sellable rooms',
      align: 'end',
      size: 112,
      csv: (row) => row.rooms,
      cell: count((row) => row.rooms),
    },
    {
      header: 'Room revenue',
      align: 'end',
      size: 128,
      csv: (row) => reportAmount(row.roomRevenue, currency),
      cell: money((row) => row.roomRevenue),
    },
    {
      header: 'Charged',
      align: 'end',
      size: 128,
      csv: (row) => reportAmount(row.revenue, currency),
      cell: money((row) => row.revenue),
    },
    {
      header: 'Paid',
      align: 'end',
      size: 128,
      csv: (row) => reportAmount(row.paid, currency),
      cell: money((row) => row.paid),
    },
    {
      header: 'Arrivals',
      align: 'end',
      size: 80,
      csv: (row) => row.arrivals,
      cell: count((row) => row.arrivals),
    },
    {
      header: 'Departures',
      align: 'end',
      size: 88,
      csv: (row) => row.departures,
      cell: count((row) => row.departures),
    },
    {
      header: 'No-show',
      align: 'end',
      size: 88,
      csv: (row) => row.noShows,
      cell: count((row) => row.noShows),
    },
    {
      header: 'Closed by',
      size: 156,
      csv: (row) =>
        row.reopenedAt ? `reopened: ${row.reopenReason}` : (row.closedBy ?? 'automatic'),
      cell: (row) => <ClosedBy row={row} />,
    },
  ];
};

/** The property's closed days over the period, the latest first, as they stood when each closed. */
export const ClosedDays = ({
  input,
}: {
  input: { propertyId: string; from: string; to: string };
}) => {
  const { t } = useTranslation('pms');
  const report = useQuery(orpc.day.list.queryOptions({ input }));
  const shiftsOn = useShiftsOn(input.propertyId);
  const [opened, setOpened] = useState<string>();
  const toggle = (day: string) => setOpened(opened === day ? undefined : day);

  const dayCell = (row: Row) =>
    shiftsOn ? (
      <DayToggle day={row.day} open={opened === row.day} onToggle={toggle} />
    ) : (
      <Day day={row.day} />
    );

  if (!report.data) {
    return report.error ? (
      <ErrorText error={report.error} />
    ) : (
      <Skeleton className="h-24 shrink-0" />
    );
  }

  return (
    <>
      <DataList
        rows={report.data.days}
        columns={columnsOf(report.data.currency, dayCell)}
        exportName="closed-days"
        exportPeriod={input}
        currency={report.data.currency}
        empty={{
          icon: FIELD_ICONS.date,
          title: t('report-no-closed-days', 'No closed days in this period'),
          hint: t(
            'report-no-closed-days-hint',
            'A day closes by the night audit, or on its own at the hour set in Settings; its figures show here.',
          ),
        }}
        rowKey={(row) => row.id}
        fitHeight={!opened}
      />
      {shiftsOn && opened && <DayShifts propertyId={input.propertyId} day={opened} />}
    </>
  );
};
