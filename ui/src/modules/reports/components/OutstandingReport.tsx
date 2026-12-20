import { useQuery } from '@tanstack/react-query';
import { Skeleton, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { daysBetween, dayIn } from '@pms/api/dates';
import { DayText, GuestName, Money } from '~/components/Cells.tsx';
import { Figure, FigureGrid } from '~/components/Figures.tsx';
import { ErrorText } from '~/components/Page.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { hotelDay } from '~/lib/format.ts';
import { useScopedProperty } from '~/lib/scopedProperty.ts';
import type { Column } from '@/reports/types/table.ts';
import type { FolioListed } from '~/lib/api.ts';
import { orpc } from '~/orpc.ts';
import { DataList } from './DataList.tsx';
import { reportAmount } from '@/reports/utils/reportAmount.ts';

/** A folio with the whole days it has been open at the hotel today. */
type Row = FolioListed & { age: number };

const Age = ({ days }: { days: number }) => {
  const { t } = useTranslation('pms');

  return t('days-count', { defaultValue: '{{count}} days', count: days });
};

const COLUMNS: Column<Row>[] = [
  {
    header: 'Folio',
    csv: (row) => row.number,
    size: 120,
    cell: (row) => (
      <Link className="underline" to={`/pms/folios/${row.id}`}>
        {row.number}
      </Link>
    ),
  },
  {
    header: 'Guest',
    csv: (row) => row.customerName ?? row.groupName ?? '',
    size: 200,
    cell: (row) => row.groupName ?? <GuestName name={row.customerName} />,
  },
  {
    header: 'Room',
    csv: (row) => row.roomNumber ?? '',
    size: 88,
    cell: (row) => row.roomNumber ?? '—',
  },
  {
    header: 'Check-out',
    csv: (row) => row.checkOut ?? '',
    size: 128,
    cell: (row) => <DayText value={row.checkOut} />,
  },
  {
    header: 'Days open',
    csv: (row) => row.age,
    align: 'end',
    size: 112,
    cell: (row) => <Age days={row.age} />,
  },
  {
    header: 'Balance',
    csv: (row) => reportAmount(row.totals.balance, row.currency),
    align: 'end',
    size: 160,
    cell: (row) => <Money amount={row.totals.balance} currency={row.currency} />,
  },
];

/** Every unsettled open folio, oldest first; the hotel has few, and the total needs them all. */
const allFolios = async (propertyId: string) => {
  const rows: FolioListed[] = [];
  let cursor: string | undefined;

  do {
    const page = await orpc.folio.list.call({
      propertyId,
      status: 'open',
      unsettled: true,
      oldestFirst: true,
      limit: 200,
      cursor,
    });

    rows.push(...page.items);
    cursor = page.nextCursor ?? undefined;
  } while (cursor);

  return rows;
};

const Totals = ({ rows }: { rows: Row[] }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const byCurrency = Map.groupBy(rows, (row) => row.currency);

  return (
    <FigureGrid className="grid-cols-2 px-3 pt-3 @3xl:grid-cols-4">
      <Figure label={t('Folios')} value={format.number(rows.length)} />
      {[...byCurrency].map(([currency, folios]) => (
        <Figure
          key={currency}
          label={t('Total owed')}
          value={
            <Money
              amount={folios.reduce((sum, folio) => sum + folio.totals.balance, 0)}
              currency={currency}
            />
          }
        />
      ))}
    </FigureGrid>
  );
};

export const OutstandingReport = ({ propertyId }: { propertyId: string }) => {
  const { t } = useTranslation('pms');
  const { timezone, currency } = useScopedProperty();

  const folios = useQuery({
    queryKey: [...orpc.folio.list.key({ input: { propertyId } }), 'outstanding'],
    queryFn: () => allFolios(propertyId),
  });

  const today = hotelDay(timezone);

  const rows = (folios.data ?? []).map((folio) => ({
    ...folio,
    age: daysBetween(dayIn(timezone, folio.createdAt), today),
  }));

  return (
    <>
      <ErrorText error={folios.error} />
      {folios.isPending && <Skeleton className="h-24" />}
      {folios.data && (
        <>
          {rows.length > 0 && <Totals rows={rows} />}
          <DataList
            rows={rows}
            columns={COLUMNS}
            exportName="outstanding-folios"
            currency={currency}
            empty={{
              icon: FIELD_ICONS.folio,
              title: t('No outstanding balances'),
              hint: t('Unsettled folios appear here, oldest first.'),
            }}
            rowKey={(row) => row.id}
          />
        </>
      )}
    </>
  );
};
