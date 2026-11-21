import { cn, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { roomStateFill } from '~/modules/rooms/roomStates.ts';
import type { Outputs } from '~/lib/api.ts';
import { useLabel } from '~/lib/format.ts';
import { CalendarHeader } from './CalendarHeader.tsx';
import { CalendarRow, DayCell } from './CalendarRow.tsx';
import { type Bar, columnsOf, type DayColumn, spanOf } from './lanes.ts';

type Grid = Outputs['calendar']['grid'];

type GridRoomType = Grid['roomTypes'][number];

export type GridRoom = Grid['rooms'][number];

/** What every row of the chart reads: the data, the nights shown and what a free night opens. */
interface View {
  grid: Grid;
  from: string;
  columns: DayColumn[];
  onNew?: (room: GridRoom, day: string) => void;
}

const reservationBars = (view: View, roomId: string | null, typeId: string) =>
  view.grid.reservations
    .filter((row) => row.roomId === roomId && (roomId !== null || row.roomTypeId === typeId))
    .flatMap((row): Bar[] => {
      const span = spanOf(
        { from: view.from, days: view.columns.length },
        row.checkIn,
        row.checkOut,
      );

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

const useBlockBars = (view: View) => {
  const valueName = useLabel();

  return (roomId: string) =>
    view.grid.blocks
      .filter((block) => block.roomId === roomId)
      .flatMap((block): Bar[] => {
        const span = spanOf(
          { from: view.from, days: view.columns.length },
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

/** A room type's own row: its name, then how many of its rooms are free each night. */
const TypeRow = ({ view, roomType }: { view: View; roomType: GridRoomType }) => {
  const { t } = useTranslation('pms');
  const cssVariables: Record<`--${string}`, string> = { '--lanes': '1' };

  const free = new Map(
    view.grid.nights
      .filter((night) => night.roomTypeId === roomType.id)
      .map((night) => [night.night, night.available]),
  );

  return (
    <div className="pms-calendar pms-lanes border-t bg-sidebar" style={cssVariables}>
      <div className="pms-label sticky left-0 z-20 flex min-w-0 items-center justify-between gap-2 border-r bg-sidebar px-3">
        <span className="py-1 text-sm font-semibold wrap-anywhere">{roomType.name}</span>
        <span className="shrink-0 text-2xs text-muted-foreground">{t('Free')}</span>
      </div>
      {view.columns.map((column) => (
        <DayCell key={column.day} column={column}>
          <span
            className={
              free.get(column.day) === 0
                ? 'flex h-full items-center justify-center text-xs font-semibold text-destructive-text tabular-nums'
                : 'flex h-full items-center justify-center text-xs text-muted-foreground tabular-nums'
            }
          >
            {free.get(column.day) ?? ''}
          </span>
        </DayCell>
      ))}
    </div>
  );
};

const RoomLabel = ({ room }: { room: GridRoom }) => {
  const valueName = useLabel();

  return (
    <>
      <span
        title={valueName(room.state)}
        className={cn('size-2 shrink-0 rounded-full', roomStateFill(room.state))}
      />
      <span className="truncate tabular-nums">{room.number}</span>
    </>
  );
};

const RoomRow = ({ view, room, bars }: { view: View; room: GridRoom; bars: Bar[] }) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { onNew } = view;

  return (
    <CalendarRow
      label={<RoomLabel room={room} />}
      columns={view.columns}
      bars={bars}
      pick={
        onNew && room.sellable
          ? {
              name: (day) =>
                t('calendar-new-on', {
                  defaultValue: 'New reservation: room {{room}}, {{day}}',
                  room: room.number,
                  day: format.date(`${day}T00:00:00`),
                }),
              open: (day) => onNew(room, day),
            }
          : undefined
      }
    />
  );
};

const RoomTypeRows = ({ view, roomType }: { view: View; roomType: GridRoomType }) => {
  const { t } = useTranslation('pms');
  const blockBars = useBlockBars(view);
  const rooms = view.grid.rooms.filter((room) => room.roomTypeId === roomType.id);
  const waiting = reservationBars(view, null, roomType.id);
  const cssVariables: Record<`--${string}`, string> = { '--lanes': '1' };

  return (
    <>
      <TypeRow view={view} roomType={roomType} />
      {rooms.map((room) => (
        <RoomRow
          key={room.id}
          view={view}
          room={room}
          bars={[...reservationBars(view, room.id, roomType.id), ...blockBars(room.id)]}
        />
      ))}
      {!rooms.length && (
        <div className="pms-calendar border-t" style={cssVariables}>
          <div className="pms-label sticky left-0 z-20 border-r bg-background" />
          <p className="pms-across px-3 py-2 text-xs text-muted-foreground">
            {t('calendar-no-rooms', 'No rooms of this type yet. Add them on the Rooms page.')}
          </p>
        </div>
      )}
      {waiting.length > 0 && (
        <CalendarRow
          label={<span className="truncate text-xs text-muted-foreground">{t('Unassigned')}</span>}
          columns={view.columns}
          bars={waiting}
        />
      )}
    </>
  );
};

/** The tape chart: each room type, its rooms, and every booking and block on its nights. */
export const CalendarGrid = ({
  grid,
  from,
  days,
  type,
  onNew,
}: {
  grid: Grid;
  from: string;
  days: string[];
  type: string;
  onNew?: (room: GridRoom, day: string) => void;
}) => {
  const cssVariables: Record<`--${string}`, string> = { '--days': String(days.length) };
  const view: View = { grid, from, columns: columnsOf(days, grid.today), onNew };
  const selected = grid.roomTypes.find(({ id }) => id === type);
  const types = selected ? [selected] : grid.roomTypes;

  return (
    <div
      className="pms-calendar-frame min-h-0 rounded-lg border bg-background"
      style={cssVariables}
    >
      <div>
        <CalendarHeader columns={view.columns} />
        {types.map((roomType) => (
          <RoomTypeRows key={roomType.id} view={view} roomType={roomType} />
        ))}
      </div>
    </div>
  );
};
