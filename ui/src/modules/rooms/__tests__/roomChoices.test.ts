import { describe, expect, it } from 'vite-plus/test';
import { pickedElsewhere, roomChoicesOf, stayFromToday } from '@/rooms/utils/roomChoices.ts';

const STD = 'type-std';
const STE = 'type-ste';

const room = (id: string, roomTypeId = STD, state = 'vacant_clean') => ({
  id,
  number: id,
  roomTypeId,
  state,
});

const free = (id: string, roomTypeId = STD) => ({ id, number: id, roomTypeId, busy: [] });

const rooms = [room('201'), room('202'), room('203'), room('900', STE)];
const busy = [free('201'), free('202'), free('203'), free('900', STE)];
const stay = { checkIn: '2026-03-10', checkOut: '2026-03-12' };

const booked = (from: string, to: string | null, number: string | null = 'RS-1') => ({
  from,
  to,
  reservationId: number && `id-${number}`,
  number,
});

describe('room choices', () => {
  it('offers the free rooms of the row’s type, in the list order', () => {
    expect(roomChoicesOf({ rooms, busy, stay, roomTypeId: STD })).toEqual({
      ids: ['201', '202', '203'],
      empty: null,
    });
  });

  it('hides a room another row of the draft took, and gives it back when that row changes', () => {
    const rows = [
      { id: 'row-1', roomId: '202', ...stay },
      { id: 'row-2', roomId: null, ...stay },
    ];

    const others = pickedElsewhere(rows, 'row-2');

    expect(roomChoicesOf({ rooms, busy, stay, roomTypeId: STD, picked: others }).ids).toEqual([
      '201',
      '203',
    ]);

    // The row that took 202 still sees it.
    expect(
      roomChoicesOf({ rooms, busy, stay, roomTypeId: STD, picked: pickedElsewhere(rows, 'row-1') })
        .ids,
    ).toContain('202');

    const changed = rows.map((row) => (row.id === 'row-1' ? { ...row, roomId: '203' } : row));

    expect(
      roomChoicesOf({
        rooms,
        busy,
        stay,
        roomTypeId: STD,
        picked: pickedElsewhere(changed, 'row-2'),
      }).ids,
    ).toEqual(['201', '202']);
  });

  it('lets two rows share a room when their nights do not overlap, including same-day turnover', () => {
    const picked = [{ roomId: '202', checkIn: '2026-03-08', checkOut: '2026-03-10' }];

    expect(roomChoicesOf({ rooms, busy, stay, roomTypeId: STD, picked }).ids).toContain('202');
    expect(
      roomChoicesOf({
        rooms,
        busy,
        stay,
        roomTypeId: STD,
        picked: [{ roomId: '202', checkIn: '2026-03-11', checkOut: '2026-03-14' }],
      }).ids,
    ).not.toContain('202');
  });

  it('leaves out rooms booked or blocked on any night of the stay, but not on the check-out day', () => {
    const saved = [
      { ...free('201'), busy: [booked('2026-03-11', '2026-03-13')] },
      { ...free('202'), busy: [booked('2026-03-12', '2026-03-15')] },
      { ...free('203'), busy: [booked('2026-03-09', null, null)] },
      free('900', STE),
    ];

    expect(roomChoicesOf({ rooms, busy: saved, stay, roomTypeId: STD }).ids).toEqual(['202']);
  });

  it('says why a picker is empty', () => {
    const allBooked = busy.map((one) => ({ ...one, busy: [booked('2026-03-01', '2026-03-20')] }));

    expect(roomChoicesOf({ rooms, busy, stay, roomTypeId: 'type-none' }).empty).toBe('none');
    expect(roomChoicesOf({ rooms, busy: allBooked, stay, roomTypeId: STD }).empty).toBe('booked');
    expect(
      roomChoicesOf({
        rooms,
        busy,
        stay,
        roomTypeId: STD,
        picked: ['201', '202', '203'].map((roomId) => ({ roomId, ...stay })),
      }).empty,
    ).toBe('picked');
    expect(
      roomChoicesOf({
        rooms: rooms.map((one) => ({ ...one, state: 'vacant_dirty' })),
        busy,
        stay,
        roomTypeId: STD,
        readyOnly: true,
      }).empty,
    ).toBe('not-ready');
  });

  it('keeps out the current room and rooms not sold, and any type when none is asked', () => {
    const sold = busy.filter((one) => one.id !== '203');

    expect(roomChoicesOf({ rooms, busy: sold, stay, exclude: '201' }).ids).toEqual(['202', '900']);
  });

  it('without dates offers the property’s rooms as before', () => {
    expect(roomChoicesOf({ rooms, roomTypeId: STE }).ids).toEqual(['900']);
  });
});

describe('a room move', () => {
  it('looks from today to check-out, or at tonight for a guest staying past it', () => {
    expect(stayFromToday('2026-03-10', '2026-03-14')).toEqual({
      checkIn: '2026-03-10',
      checkOut: '2026-03-14',
    });
    expect(stayFromToday('2026-03-10', '2026-03-09')).toEqual({
      checkIn: '2026-03-10',
      checkOut: '2026-03-11',
    });
  });
});
