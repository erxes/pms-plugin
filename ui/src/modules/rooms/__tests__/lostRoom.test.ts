import { ORPCError } from '@orpc/client';
import { describe, expect, it } from 'vite-plus/test';
import { lostRoomOf, roomsWentOf, withoutRoom } from '@/rooms/utils/lostRoom.ts';

describe('a room another desk took first', () => {
  it('is read from the refusal', () => {
    const taken = new ORPCError('ROOM_TAKEN', {
      data: { roomId: 'room-202', room: '202', reservationId: 'r-1', number: 'RS-1' },
    });

    expect(lostRoomOf(taken)).toBe('room-202');
    expect(
      lostRoomOf(new ORPCError('ROOM_BLOCKED', { data: { roomId: 'room-9', room: '9' } })),
    ).toBe('room-9');
    expect(lostRoomOf(new ORPCError('NO_AVAILABILITY', { data: { nights: [] } }))).toBeNull();
    expect(lostRoomOf(new Error('offline'))).toBeNull();
  });

  it('makes the room counts stale, as rooms of a type running out does', () => {
    const shortage = { shortages: [] };

    expect(roomsWentOf(new ORPCError('GROUP_SHORT', { data: shortage }))).toBe(true);
    expect(roomsWentOf(new ORPCError('NO_AVAILABILITY', { data: { nights: [] } }))).toBe(true);
    expect(roomsWentOf(new ORPCError('ROOM_BLOCKED', { data: { roomId: 'r', room: '9' } }))).toBe(
      true,
    );
    expect(roomsWentOf(new ORPCError('NO_RATE', { data: { date: '2026-01-01' } }))).toBe(false);
    expect(roomsWentOf(new Error('offline'))).toBe(false);
  });

  it('is let go from the row that chose it, keeping the rest of the draft', () => {
    const rows = [
      { id: 'a', roomId: 'room-201', adults: 2 },
      { id: 'b', roomId: 'room-202', adults: 1 },
      { id: 'c', roomId: null, adults: 2 },
    ];

    expect(withoutRoom(rows, 'room-202')).toEqual([
      rows[0],
      { id: 'b', roomId: null, adults: 1 },
      rows[2],
    ]);
  });
});
