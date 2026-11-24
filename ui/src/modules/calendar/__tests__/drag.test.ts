import { describe, expect, it } from 'vite-plus/test';
import type { DragSource, Dragging, Grip } from '@/calendar/types/drag.ts';
import { dropOf, landingOf } from '@/calendar/utils/drag.ts';

const booking: DragSource = {
  kind: 'booking',
  id: 'reservation-1',
  number: 'RS-000001',
  checkIn: '2026-11-21',
  checkOut: '2026-11-23',
  roomId: '101',
};

const stay: DragSource = { ...booking, kind: 'stay', id: 'stay-1' };

const drag = (
  source: DragSource,
  grip: Grip,
  over: { roomId: string; day: string },
  origin = '2026-11-21',
): Dragging => ({ source, grip, origin, over });

describe('dragging a bar on the calendar', () => {
  it('moves a booking by the nights it was dragged, into the room it lands on', () => {
    expect(dropOf(drag(booking, 'move', { roomId: '102', day: '2026-11-24' }))).toEqual({
      kind: 'booking',
      id: 'reservation-1',
      checkIn: '2026-11-24',
      checkOut: '2026-11-26',
      roomId: '102',
    });
  });

  it('keeps at least one night when an edge is dragged past the other', () => {
    expect(dropOf(drag(booking, 'end', { roomId: '102', day: '2026-11-19' }))).toMatchObject({
      checkIn: '2026-11-21',
      checkOut: '2026-11-22',
      roomId: '101',
    });
    expect(dropOf(drag(booking, 'end', { roomId: '101', day: '2026-11-24' }))).toMatchObject({
      checkIn: '2026-11-21',
      checkOut: '2026-11-25',
      roomId: '101',
    });
    expect(dropOf(drag(booking, 'start', { roomId: '101', day: '2026-11-25' }))).toMatchObject({
      checkIn: '2026-11-22',
      checkOut: '2026-11-23',
    });
  });

  it('saves nothing when the bar lands where it started', () => {
    expect(
      dropOf(drag(booking, 'move', { roomId: '101', day: '2026-11-22' }, '2026-11-22')),
    ).toBeNull();
  });

  it('moves a guest in house to another room without touching their dates', () => {
    expect(dropOf(drag(stay, 'move', { roomId: '102', day: '2026-11-25' }))).toEqual({
      kind: 'move',
      id: 'stay-1',
      roomId: '102',
    });
    expect(dropOf(drag(stay, 'move', { roomId: '101', day: '2026-11-25' }))).toBeNull();
  });

  it('extends a stay but never shortens it', () => {
    expect(dropOf(drag(stay, 'end', { roomId: '101', day: '2026-11-24' }))).toEqual({
      kind: 'extend',
      id: 'stay-1',
      checkOut: '2026-11-25',
    });
    expect(dropOf(drag(stay, 'end', { roomId: '101', day: '2026-11-21' }))).toBeNull();
  });

  it('outlines where the bar lands, in its new room', () => {
    expect(landingOf(drag(stay, 'move', { roomId: '102', day: '2026-11-21' }))).toEqual({
      roomId: '102',
      checkIn: '2026-11-21',
      checkOut: '2026-11-23',
    });
    expect(landingOf(drag(stay, 'end', { roomId: '102', day: '2026-11-23' }))).toEqual({
      roomId: '101',
      checkIn: '2026-11-21',
      checkOut: '2026-11-24',
    });
    expect(landingOf(null)).toBeNull();
  });

  it('moves a booking to another room on the same nights', () => {
    expect(
      dropOf(drag(booking, 'move', { roomId: '102', day: '2026-11-22' }, '2026-11-22')),
    ).toEqual({
      kind: 'booking',
      id: 'reservation-1',
      checkIn: '2026-11-21',
      checkOut: '2026-11-23',
      roomId: '102',
    });
  });

  it('moves the arrival earlier from the start edge', () => {
    expect(dropOf(drag(booking, 'start', { roomId: '101', day: '2026-11-19' }))).toMatchObject({
      checkIn: '2026-11-19',
      checkOut: '2026-11-23',
    });
  });

  it('saves nothing when a stay is dragged to its own last night', () => {
    expect(dropOf(drag(stay, 'end', { roomId: '101', day: '2026-11-22' }))).toBeNull();
    expect(dropOf(drag(stay, 'start', { roomId: '101', day: '2026-11-19' }))).toBeNull();
  });

  it('outlines a booking in the room it lands on, and nothing when it has no room', () => {
    expect(landingOf(drag(booking, 'end', { roomId: '101', day: '2026-11-23' }))).toEqual({
      kind: 'booking',
      id: 'reservation-1',
      checkIn: '2026-11-21',
      checkOut: '2026-11-24',
      roomId: '101',
    });
    expect(
      landingOf(drag({ ...booking, roomId: null }, 'end', { roomId: '101', day: '2026-11-23' })),
    ).toBeNull();
    expect(
      landingOf(drag({ ...stay, roomId: null }, 'end', { roomId: '101', day: '2026-11-23' })),
    ).toBeNull();
    expect(landingOf(drag(booking, 'move', { roomId: '101', day: '2026-11-21' }))).toBeNull();
  });
});
