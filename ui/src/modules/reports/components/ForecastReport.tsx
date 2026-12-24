import { IconCalendarOff } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Badge, Select, Skeleton } from 'erxes-ui';
import { lazy, Suspense } from 'react';
import { useTranslation } from 'react-i18next';
import { Blank } from '~/components/Blank.tsx';
import { Money, Percent } from '~/components/Cells.tsx';
import { Section } from '~/components/Section.tsx';
import { ErrorText } from '~/components/Page.tsx';
import type { Outputs } from '~/lib/api.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { orpc } from '~/orpc.ts';
import { FORECAST_DAYS } from '@/reports/states/reportParams.ts';
import { reportAmount } from '@/reports/utils/reportAmount.ts';
import type { Column } from '@/reports/types/table.ts';
import { sumOf, shareOf } from '@/reports/utils/totals.ts';
import { DataList, shareColumn } from './DataList.tsx';
import { RoomFigures } from './ReportFigures.tsx';
import { RoomsToSell } from './RoomsToSell.tsx';
import { columnsOf, Count, countCell, type Row } from './ReportTables.tsx';

const Trend = lazy(() =>
  import('./DailyTrend.tsx').then(({ DailyTrend }) => ({ default: DailyTrend })),
);

type Forecast = Outputs['report']['forecast'];

type Days = (typeof FORECAST_DAYS)[number];

type ForecastRow = Row & Forecast['total'];

type RoomTypeRow = Forecast['roomTypes'][number];

/** Below this occupancy a night needs selling; at or above the other it is nearly full. */
const LOW = 50;
const NEAR_FULL = 90;

/** How many nights ahead the forecast looks. */
export const ForecastDays = ({ days, onDays }: { days: Days; onDays: (days: Days) => void }) => {
  const { t } = useTranslation('pms');

  const label = (count: number) =>
    t('forecast-next-nights', { defaultValue: 'Next {{count}} nights', count });

  return (
    <Select
      value={String(days)}
      onValueChange={(value) => {
        const next = FORECAST_DAYS.find((option) => String(option) === value);

        if (next) {
          onDays(next);
        }
      }}
    >
      <Select.Trigger aria-label={t('Forecast period')} className="w-fit">
        <Select.Value>{label(days)}</Select.Value>
      </Select.Trigger>
      <Select.Content>
        {FORECAST_DAYS.map((option) => (
          <Select.Item key={option} value={String(option)}>
            {label(option)}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
};

const demandOf = (row: ForecastRow) => {
  if (row.isTotal || row.occupancy === null) return null;

  if (row.occupancy < LOW) return 'Low';

  return row.occupancy >= NEAR_FULL ? 'Nearly full' : null;
};

const Demand = ({ row }: { row: ForecastRow }) => {
  const { t } = useTranslation('pms');

  const text = demandOf(row);

  // A slow night is a chance to sell, not a fault, so it reads as information.
  return text && <Badge variant={text === 'Nearly full' ? 'success' : 'info'}>{t(text)}</Badge>;
};

/**
 * The rooms a night can be sold from, before blocks and bookings. Its own label keeps it apart
 * from the rooms still left to sell, which the grid above the tables shows.
 */
const asTotalRooms = <T,>(columns: Column<T>[]): Column<T>[] =>
  columns.map((column) =>
    column.key === 'available' ? { ...column, header: 'Total rooms to use' } : column,
  );

const dayColumnsOf = (currency: string, t: (key: string) => string): Column<ForecastRow>[] => {
  // A night's RevPAR is its occupancy times its ADR, so the nights leave it to the headline.
  // The nights ahead have no guest staying past check-out yet.
  return [
    ...asTotalRooms(columnsOf<ForecastRow>(currency, t('Total'))).filter(
      (column) => column.header !== 'RevPAR' && column.header !== 'Overstays',
    ),
    {
      header: 'Tentative',
      align: 'end',
      size: 112,
      csv: (row) => row.tentative,
      cell: countCell((row: ForecastRow) => row.tentative),
    },
    {
      header: 'Demand',
      csv: (row) => {
        const text = demandOf(row);

        return text ? t(text) : null;
      },
      size: 112,
      cell: (row) => <Demand row={row} />,
    },
    {
      header: 'Booked this week',
      align: 'end',
      size: 96,
      csv: (row) => row.pickedUp,
      cell: countCell((row: ForecastRow) => row.pickedUp),
    },
    {
      header: 'Cancelled this week',
      align: 'end',
      size: 96,
      csv: (row) => row.cancelled,
      cell: countCell((row: ForecastRow) => row.cancelled),
    },
    {
      header: 'Same night last year',
      align: 'end',
      size: 104,
      csv: (row) => row.lastYear,
      cell: countCell((row: ForecastRow) => row.lastYear),
    },
  ];
};

/** The room types added up, for the row that leads their table. */
export const roomTypeTotal = (rows: RoomTypeRow[]): RoomTypeRow => {
  const available = sumOf(rows, (row) => row.available);
  const sold = sumOf(rows, (row) => row.sold);
  const overstays = sumOf(rows, (row) => row.overstays);
  const roomRevenue = sumOf(rows, (row) => row.roomRevenue);

  return {
    roomTypeId: 'total',
    name: '',
    rooms: sumOf(rows, (row) => row.rooms),
    outOfOrder: sumOf(rows, (row) => row.outOfOrder),
    available,
    sold,
    overstays,
    roomRevenue,
    occupancy: shareOf(sold, available),
    adr: sold > overstays ? Math.round(roomRevenue / (sold - overstays)) : null,
  };
};

export const roomTypeColumnsOf = (currency: string, revenue: number): Column<RoomTypeRow>[] => [
  { header: 'Room type', csv: (row) => row.name, cell: (row) => row.name },
  {
    key: 'available',
    header: 'Rooms available',
    csv: (row) => row.available,
    align: 'end',
    size: 160,
    cell: (row) => <Count value={row.available} />,
  },
  {
    header: 'Sold',
    csv: (row) => row.sold,
    align: 'end',
    cell: (row) => <Count value={row.sold} />,
  },
  {
    header: 'Occupancy',
    csv: (row) => row.occupancy,
    align: 'end',
    size: 120,
    cell: (row) => <Percent value={row.occupancy} />,
  },
  {
    header: 'ADR',
    csv: (row) => reportAmount(row.adr, currency),
    align: 'end',
    size: 124,
    cell: (row) => <Money amount={row.adr} currency={currency} />,
  },
  {
    header: 'Room revenue',
    csv: (row) => reportAmount(row.roomRevenue, currency),
    align: 'end',
    size: 140,
    cell: (row) => <Money amount={row.roomRevenue} currency={currency} />,
  },
  shareColumn((row) => row.roomRevenue, revenue),
];

const ForecastTables = ({ forecast }: { forecast: Forecast }) => {
  const { t } = useTranslation('pms');
  const days = forecast.days.map((day) => ({ ...day, isTotal: false }));

  return (
    <>
      <Section title={t('Each night')}>
        <DataList
          rows={[{ ...forecast.total, day: 'total', isTotal: true }, ...days]}
          columns={dayColumnsOf(forecast.currency, t)}
          exportName="forecast-nights"
          exportPeriod={forecast}
          currency={forecast.currency}
          exportLabel={t('Each night')}
          empty={{
            icon: FIELD_ICONS.date,
            title: t('report-no-days', 'No days in this period'),
            hint: t('forecast-no-days-hint', 'Pick how many nights ahead to look.'),
          }}
          rowKey={(row) => row.day}
        />
      </Section>
      <Section title={t('By room type')}>
        <DataList
          rows={forecast.roomTypes}
          total={roomTypeTotal(forecast.roomTypes)}
          columns={asTotalRooms(roomTypeColumnsOf(forecast.currency, forecast.total.roomRevenue))}
          exportName="forecast-room-types"
          exportPeriod={forecast}
          currency={forecast.currency}
          exportLabel={t('By room type')}
          empty={{
            icon: FIELD_ICONS.room,
            title: t('forecast-no-rooms', 'No sellable rooms yet'),
            hint: t('forecast-no-rooms-hint', 'Add rooms to a room type to forecast them.'),
          }}
          rowKey={(row) => row.roomTypeId}
        />
      </Section>
    </>
  );
};

const NothingAhead = ({ days }: { days: Days }) => {
  const { t } = useTranslation('pms');

  return (
    <Section title={t('Occupancy by day')}>
      <Blank
        icon={IconCalendarOff}
        title={t('forecast-nothing-booked', 'Nothing booked for these nights')}
        hint={t('forecast-nothing-booked-hint', {
          defaultValue:
            'Reservations for the next {{count}} nights, this week’s bookings and cancellations, and last year’s nights show here.',
          count: days,
        })}
      />
    </Section>
  );
};

/**
 * The nights ahead from tomorrow as the books stand: the headline figures, the rooms left to
 * sell of each room type on each night, each night with
 * what was booked and cancelled this week and the same night a year ago, and each room type.
 */
export const ForecastReport = ({ propertyId, days }: { propertyId: string; days: Days }) => {
  const forecast = useQuery(orpc.report.forecast.queryOptions({ input: { propertyId, days } }));

  if (!forecast.data) {
    return (
      <>
        <ErrorText error={forecast.error} />
        {forecast.isLoading && <Skeleton className="h-24 shrink-0" />}
      </>
    );
  }

  const { total } = forecast.data;

  const booked =
    total.sold + total.tentative + total.pickedUp + total.cancelled + total.lastYear > 0;

  return (
    <div className="flex flex-col gap-4">
      <RoomFigures summary={forecast.data} />
      {booked ? (
        <Suspense fallback={<Skeleton className="h-72" />}>
          <Trend forecast days={forecast.data.days} currency={forecast.data.currency} />
        </Suspense>
      ) : (
        <NothingAhead days={days} />
      )}
      <RoomsToSell propertyId={propertyId} from={forecast.data.from} to={forecast.data.to} />
      <ForecastTables forecast={forecast.data} />
    </div>
  );
};
