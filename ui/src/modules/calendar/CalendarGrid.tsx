import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { Outputs } from '~/lib/api.ts';
import { useLabel } from '~/lib/format.ts';
import { CalendarRow, DayCell } from './CalendarRow.tsx';
import { type Bar, spanOf } from './lanes.ts';

type Grid = Outputs['calendar']['grid'];

type GridRoomType = Grid['roomTypes'][number];

interface Range {
  from: string;
  days: string[];
}

const reservationBars = (grid: Grid, range: Range, roomId: string | null, typeId: string) =>
  grid.reservations
    .filter((row) => row.roomId === roomId && (roomId !== null || row.roomTypeId === typeId))
    .flatMap((row): Bar[] => {
      const span = spanOf({ from: range.from, days: range.days.length }, row.checkIn, row.checkOut);

      return span
        ? [
            {
              id: row.id,
              label: row.guestName ?? row.number,
              title: row.guestName ? `${row.number} · ${row.guestName}` : row.number,
              tone: row.status,
              to: `/pms/reservations/${row.id}`,
              ...span,
            },
          ]
        : [];
    });

const useBlockBars = (grid: Grid, range: Range) => {
  const valueName = useLabel();

  return (roomId: string) =>
    grid.blocks
      .filter((block) => block.roomId === roomId)
      .flatMap((block): Bar[] => {
        const span = spanOf(
          { from: range.from, days: range.days.length },
          block.fromDate,
          block.toDate,
        );

        const name = valueName(block.kind);

        return span
          ? [
              {
                id: block.id,
                label: block.reason || name,
                title: block.reason ? `${name}: ${block.reason}` : name,
                tone: block.kind,
                to: null,
                ...span,
              },
            ]
          : [];
      });
};

const HeaderRow = ({ days, today }: { days: string[]; today: string }) => {
  const format = useFormat();
  const cssVariables: Record<`--${string}`, string> = { '--lanes': '1' };

  return (
    <div className="pms-calendar bg-muted" style={cssVariables}>
      <div className="pms-label" />
      {days.map((day, index) => (
        <DayCell key={day} index={index} today={day === today}>
          {/* The first day shown and each first of a month name the month. */}
          {format.date(
            `${day}T00:00:00`,
            index === 0 || day.endsWith('-01') ? 'EEE d MMM' : 'EEE d',
          )}
        </DayCell>
      ))}
    </div>
  );
};

const AvailabilityRow = ({
  grid,
  roomType,
  range,
}: {
  grid: Grid;
  roomType: GridRoomType;
  range: Range;
}) => {
  const cssVariables: Record<`--${string}`, string> = { '--lanes': '1' };

  const free = new Map(
    grid.nights
      .filter((night) => night.roomTypeId === roomType.id)
      .map((night) => [night.night, night.available]),
  );

  return (
    <div className="pms-calendar border-t bg-muted" style={cssVariables}>
      <div className="pms-label truncate px-2 py-1 text-sm font-semibold">{roomType.name}</div>
      {range.days.map((day, index) => (
        <DayCell key={day} index={index} today={day === grid.today}>
          {free.get(day) ?? ''}
        </DayCell>
      ))}
    </div>
  );
};

const RoomTypeRows = ({
  grid,
  roomType,
  range,
}: {
  grid: Grid;
  roomType: GridRoomType;
  range: Range;
}) => {
  const { t } = useTranslation('pms');
  const blockBars = useBlockBars(grid, range);

  return (
    <>
      <AvailabilityRow grid={grid} roomType={roomType} range={range} />
      {grid.rooms
        .filter((room) => room.roomTypeId === roomType.id)
        .map((room) => (
          <CalendarRow
            key={room.id}
            label={room.number}
            days={range.days}
            today={grid.today}
            bars={[...reservationBars(grid, range, room.id, roomType.id), ...blockBars(room.id)]}
          />
        ))}
      <CalendarRow
        label={t('Unassigned')}
        days={range.days}
        today={grid.today}
        bars={reservationBars(grid, range, null, roomType.id)}
        muted
      />
    </>
  );
};

export const CalendarGrid = ({
  grid,
  from,
  days,
}: {
  grid: Grid;
  from: string;
  days: string[];
}) => {
  const { t } = useTranslation('pms');
  const cssVariables: Record<`--${string}`, string> = { '--days': String(days.length) };
  const range = { from, days };

  return (
    <div className="overflow-x-auto rounded-lg border" style={cssVariables}>
      <div className="min-w-max">
        <HeaderRow days={days} today={grid.today} />
        {grid.roomTypes.map((roomType) => (
          <RoomTypeRows key={roomType.id} grid={grid} roomType={roomType} range={range} />
        ))}
        {!grid.roomTypes.length && (
          <p className="p-6 text-center text-sm text-muted-foreground">{t('No room types yet')}</p>
        )}
      </div>
    </div>
  );
};
