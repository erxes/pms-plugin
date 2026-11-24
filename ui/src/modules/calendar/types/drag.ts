import type { MouseEvent, PointerEvent } from 'react';

/** What a bar's drag changes: a booking's dates and room, or the room and end of a stay. */
export interface DragSource {
  kind: 'booking' | 'stay';
  /** The reservation for a booking, the stay for a guest in house. */
  id: string;
  number: string;
  checkIn: string;
  checkOut: string;
  roomId: string | null;
}

/** The bar's body moves it; its edges move the arrival or the departure. */
export type Grip = 'move' | 'start' | 'end';

/** A night of a room, under the pointer. */
export interface DragCell {
  roomId: string;
  day: string;
}

export interface Dragging {
  source: DragSource;
  grip: Grip;
  /** The night the bar was picked up on. */
  origin: string;
  over: DragCell;
}

/** What a drop saves: `reservation.modify`, `stay.move` or `stay.extend`. */
export type Drop =
  | { kind: 'booking'; id: string; checkIn: string; checkOut: string; roomId: string | null }
  | { kind: 'move'; id: string; roomId: string }
  | { kind: 'extend'; id: string; checkOut: string };

interface GripHandlers {
  onPointerDown: (event: PointerEvent<HTMLElement>) => void;
}

/** The chart's drag: what is held now, and the pointer handlers for a bar's grips. */
export interface CalendarDrag {
  dragging: Dragging | null;
  grip: (source: DragSource, grip: Grip) => GripHandlers;
  /** Swallows the click that ends a drag, so the bar's link does not open. */
  onClickCapture: (event: MouseEvent<HTMLElement>) => void;
}

/** Where the press began: its night, and the point a drag is measured from. */
export interface Press {
  source: DragSource;
  grip: Grip;
  origin: string;
  x: number;
  y: number;
  element: HTMLElement;
}
