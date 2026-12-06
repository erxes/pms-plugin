import type { ReactNode } from 'react';
import type { Outputs } from '~/lib/api.ts';
import type { NoteMark } from '~/lib/notes.ts';
import type { CalendarDrag, DragSource } from './drag.ts';

export interface Bar extends Span {
  id: string;
  label: string;
  title: string;
  tone: string;
  to: string | null;
  roomAction?: 'Assign room' | 'Change room' | 'Move room';
  /** What dragging the bar changes, when the member may change it. */
  drag?: DragSource;
  /** Whether the booking or its group has notes, and whether one is important. */
  note?: NoteMark;
}

export interface Placed extends Bar {
  lane: number;
}

export type DayKind = 'today' | 'weekend' | 'plain';

/** A night's column: its day, its place in the range and how its cells are shaded. */
export interface DayColumn {
  day: string;
  index: number;
  kind: DayKind;
  past: boolean;
}

type Grid = Outputs['calendar']['grid'];

type GridRoomType = Grid['roomTypes'][number];

export type GridRoom = Grid['rooms'][number];

export type GridReservation = Grid['reservations'][number];

/** What a list of bookings reads from the chart: room numbers and which bookings have notes. */
export type ListedGrid = { rooms: Grid['rooms']; noteMarks: Grid['noteMarks'] };

/** What every row of the chart reads: the data, the nights shown and what a free night opens. */
export interface CalendarView {
  grid: Grid;
  from: string;
  timezone: string;
  columns: DayColumn[];
  canAssign: boolean;
  canMove: boolean;
  onNew?: (room: GridRoom, day: string) => void;
  drag?: CalendarDrag;
  assignment?: {
    reservation: GridReservation;
    roomIds: ReadonlySet<string>;
    assign: (roomId: string) => void;
    pending: boolean;
  };
}

export interface CalendarGridProps {
  grid: Grid;
  from: string;
  timezone: string;
  days: string[];
  type: string;
  onNew?: CalendarView['onNew'];
}

export interface CalendarRoomTypeProps {
  view: CalendarView;
  roomType: GridRoomType;
}

export interface CalendarRoomRowProps {
  view: CalendarView;
  room: GridRoom;
  bars: Bar[];
}

/** What a free night of a room does when picked: its button's name, and the action. */
interface Pick {
  name: (day: string) => string;
  open: (day: string) => void;
}

/** Where a bar sits among the nights shown: the first night's place and how many it covers. */
export interface Span {
  start: number;
  span: number;
}

export interface DayCellProps {
  column: DayColumn;
  /** The room the night belongs to, so a dragged bar can land on it. */
  roomId?: string;
  children?: ReactNode;
}

export interface CalendarRowProps {
  label: ReactNode;
  columns: DayColumn[];
  bars: Bar[];
  pick?: Pick;
  /** The room the row shows, so a dragged bar can land on its nights. */
  roomId?: string;
  drag?: CalendarDrag;
  /** Where a dragged bar would land in this row. */
  landing?: Span | null;
  assignment?: { landing: Span; label: string; assign: () => void; pending: boolean } | undefined;
}

export interface CalendarBarProps {
  bar: Placed;
  drag?: CalendarDrag;
}
