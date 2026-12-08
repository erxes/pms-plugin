import { memberQueries } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { memberName, Skeleton, useFormat, useMembersById } from 'erxes-ui';
import { Fragment } from 'react';
import { useTranslation } from 'react-i18next';
import { DateTimeText, Money } from '~/components/Cells.tsx';
import { MemberName } from '~/components/MemberField.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useLabel } from '~/lib/format.ts';
import { orpc } from '~/orpc.ts';
import { DataList } from '@/reports/components/DataList.tsx';
import { reportAmount } from '@/reports/utils/reportAmount.ts';
import type { Column } from '@/reports/types/table.ts';
import { Difference } from '@/shifts/components/CloseShiftPanel.tsx';
import type { Shift } from '@/shifts/types.ts';

const iso = (value: Date | null) => (value ? new Date(value).toISOString() : '');

/** A count's difference from what the drawer should have held, and the reason given for it. */
const Variance = ({
  counted,
  expected,
  reason,
  currency,
}: {
  counted: number | null;
  expected: number | null;
  reason: string;
  currency: string;
}) =>
  counted === null ? null : (
    <span className="flex flex-col items-end">
      <Difference amount={counted - (expected ?? 0)} currency={currency} />
      {reason && <span className="text-xs text-muted-foreground">{reason}</span>}
    </span>
  );

const Totals = ({ shift, currency }: { shift: Shift; currency: string }) => {
  const methodName = useLabel();

  return shift.totals.map((total, index) => (
    <Fragment key={`${total.method}-${total.currency ?? currency}`}>
      {index > 0 && ' · '}
      {methodName(total.method)}{' '}
      <Money amount={total.amount} currency={total.currency ?? currency} />
    </Fragment>
  ));
};

/** What the holder counted at the open and the close, and how far each was from the expected. */
const countColumns = (currency: string): Column<Shift>[] => {
  const amount = (value: number | null) => (value === null ? '' : reportAmount(value, currency));

  return [
    {
      header: 'Opening count',
      align: 'end',
      size: 140,
      csv: (row) => amount(row.openingCounted),
      cell: (row) => <Money amount={row.openingCounted} currency={currency} />,
    },
    {
      header: 'Opening difference',
      align: 'end',
      size: 170,
      csv: (row) => amount(row.openingCounted - row.openingExpected),
      cell: (row) => (
        <Variance
          counted={row.openingCounted}
          expected={row.openingExpected}
          reason={row.openingReason}
          currency={currency}
        />
      ),
    },
    {
      header: 'Closing count',
      align: 'end',
      size: 140,
      csv: (row) => amount(row.closingCounted),
      cell: (row) => <Money amount={row.closingCounted} currency={currency} />,
    },
    {
      header: 'Closing difference',
      align: 'end',
      size: 170,
      csv: (row) =>
        row.closingCounted === null ? '' : amount(row.closingCounted - (row.closingExpected ?? 0)),
      cell: (row) => (
        <Variance
          counted={row.closingCounted}
          expected={row.closingExpected}
          reason={row.closingReason}
          currency={currency}
        />
      ),
    },
  ];
};

/** The day report's columns for its shifts; each cell is what the table shows for a shift. */
export const useDayShiftColumns = (
  currency: string,
  nameOf: (id: string) => string,
): Column<Shift>[] => {
  const methodName = useLabel();

  return [
    {
      header: 'Cash drawer',
      size: 140,
      csv: (row) => row.drawerName,
      cell: (row) => row.drawerName,
    },
    {
      header: 'Holder',
      size: 160,
      csv: (row) => nameOf(row.holderId),
      cell: (row) => <MemberName id={row.holderId} plain />,
    },
    {
      header: 'Shift time',
      size: 110,
      csv: (row) => row.periodName ?? '',
      cell: (row) => row.periodName,
    },
    {
      header: 'Opened',
      size: 170,
      csv: (row) => iso(row.openedAt),
      cell: (row) => <DateTimeText value={row.openedAt} propertyId={row.propertyId} />,
    },
    {
      header: 'Closed',
      size: 170,
      csv: (row) => iso(row.closedAt),
      cell: (row) => <DateTimeText value={row.closedAt} propertyId={row.propertyId} />,
    },
    ...countColumns(currency),
    {
      header: 'Takings',
      size: 260,
      csv: (row) =>
        row.totals
          .map((total) =>
            [
              methodName(total.method),
              total.currency,
              reportAmount(total.amount, total.currency ?? currency),
            ]
              .filter((part) => part !== null)
              .join(' '),
          )
          .join('; '),
      cell: (row) => <Totals shift={row} currency={currency} />,
    },
  ];
};

/** A closed day's shifts as a table: who held which drawer, what they counted and took. */
const DayShiftsTable = ({
  day,
  shifts,
  currency,
  nameOf,
}: {
  day: string;
  shifts: Shift[];
  currency: string;
  nameOf: (id: string) => string;
}) => {
  const { t } = useTranslation('pms');

  return (
    <DataList
      rows={shifts}
      columns={useDayShiftColumns(currency, nameOf)}
      exportName={`shifts-${day}`}
      currency={currency}
      empty={{
        icon: FIELD_ICONS.date,
        title: t('report-no-day-shifts', 'No shifts opened this day'),
        hint: t('report-no-day-shifts-hint', 'A shift shows under the day it was opened.'),
      }}
      rowKey={(row) => row.id}
    />
  );
};

/** The cash shifts opened on a closed day, under the day's row. */
export const DayShifts = ({ propertyId, day }: { propertyId: string; day: string }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const report = useQuery(orpc.day.shifts.queryOptions({ input: { propertyId, day } }));

  const members = useMembersById(
    report.data?.shifts.map((shift) => shift.holderId) ?? [],
    memberQueries,
  );

  const nameOf = (id: string) => {
    const member = members.get(id);

    return member ? memberName(member) : id;
  };

  return (
    <section className="flex flex-col gap-2 pt-4">
      <h3 className="text-sm font-medium">
        {t('day-shifts', 'Cash shifts opened on {{day}}', {
          day: format.date(`${day}T00:00:00`, 'EEE, MMM d'),
        })}
      </h3>
      {report.data ? (
        <DayShiftsTable
          day={day}
          shifts={report.data.shifts}
          currency={report.data.currency}
          nameOf={nameOf}
        />
      ) : report.error ? (
        <ErrorText error={report.error} />
      ) : (
        <Skeleton className="h-24 shrink-0" />
      )}
    </section>
  );
};
