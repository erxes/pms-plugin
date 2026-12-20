import { describe, expect, it, vi } from 'vite-plus/test';
import type { DragSource } from '@/calendar/types/drag.ts';
import type { Bar, CalendarView } from '@/calendar/types/grid.ts';
import { columnsOf } from '@/calendar/utils/lanes.ts';
import { reservationBars } from '@/calendar/utils/reservationBars.ts';

vi.mock('~/orpc.ts', () => ({ PLUGIN: 'pms' }));

type Booking = CalendarView['grid']['reservations'][number];

const firstDay = '2026-11-21';
const secondDay = '2026-11-22';
const bookedAt = new Date('2026-11-20T00:00:00Z');

const booking = (fields: Partial<Booking> = {}): Booking => ({
  id: 'reservation-1',
  number: 'RS-000001',
  propertyId: 'hotel',
  roomTypeId: 'standard',
  roomTypeName: 'Standard',
  ota: null,
  roomId: null,
  roomNumber: null,
  customerId: null,
  companyId: null,
  customerName: null,
  guestId: null,
  guestName: null,
  ratePlanId: 'nightly',
  groupId: null,
  groupName: '',
  channel: 'direct',
  checkIn: firstDay,
  checkOut: '2026-11-23',
  adults: 1,
  children: 0,
  status: 'confirmed',
  heldUntil: null,
  currency: 'MNT',
  price: {
    ratePlanId: 'nightly',
    ratePlanCode: 'NIGHTLY',
    ratePlanName: 'Nightly',
    mealPlan: '',
    nights: [],
    roomTotal: 200_000,
    discount: 0,
    taxPercent: 0,
    taxIncluded: false,
    tax: 0,
    total: 200_000,
    quotedAt: bookedAt.toISOString(),
  },
  totalAmount: 200_000,
  depositAmount: 0,
  cancellationPolicy: [],
  specialRequests: '',
  externalReference: null,
  channelBookingId: null,
  confirmedAt: bookedAt,
  cancelledAt: null,
  cancelReason: null,
  archivedAt: null,
  createdBy: 'receptionist',
  createdAt: bookedAt,
  updatedAt: bookedAt,
  holdExpired: false,
  ...fields,
});

const calendar = (
  reservations: Booking[],
  access: Pick<CalendarView, 'canAssign' | 'canMove'>,
  noteMarks: CalendarView['grid']['noteMarks'] = {},
): CalendarView => ({
  from: firstDay,
  timezone: 'Asia/Ulaanbaatar',
  columns: columnsOf([firstDay, secondDay], firstDay),
  grid: {
    today: firstDay,
    roomTypes: [],
    rooms: [],
    reservations,
    blocks: [],
    holds: [],
    nights: [],
    stays: [{ id: 'stay-1', reservationId: 'in-house' }],
    noteMarks,
    nextChangeIn: null,
  },
  ...access,
});

const source = (kind: DragSource['kind'], id: string): DragSource => ({
  kind,
  id,
  number: 'RS-000001',
  checkIn: firstDay,
  checkOut: '2026-11-23',
  roomId: '101',
});

interface RoomActionCase {
  status: Booking['status'];
  roomId: Booking['roomId'];
  canAssign: boolean;
  canMove: boolean;
  action: Bar['roomAction'] | null;
}

const roomActions: RoomActionCase[] = [
  { status: 'pending', roomId: null, canAssign: true, canMove: false, action: 'Assign room' },
  { status: 'confirmed', roomId: null, canAssign: true, canMove: true, action: 'Assign room' },
  { status: 'confirmed', roomId: '101', canAssign: true, canMove: false, action: 'Change room' },
  { status: 'pending', roomId: null, canAssign: false, canMove: true, action: null },
  { status: 'checked_in', roomId: '101', canAssign: false, canMove: true, action: 'Move room' },
  { status: 'checked_in', roomId: '101', canAssign: true, canMove: false, action: null },
  { status: 'checked_out', roomId: '101', canAssign: true, canMove: true, action: null },
];

describe('calendar reservation bars', () => {
  it.each(roomActions)(
    'offers $action for $status with assignment $canAssign and moves $canMove',
    ({ status, roomId, canAssign, canMove, action }) => {
      const view = calendar([booking({ status, roomId })], { canAssign, canMove });
      const bars = reservationBars(view, roomId, 'standard');

      expect(bars).toHaveLength(1);
      expect(bars[0]?.roomAction ?? null).toBe(action);
    },
  );

  it('runs a guest still in house after check-out to tonight, marked as past check-out', () => {
    const view = calendar(
      [
        booking({
          id: 'in-house',
          roomId: '101',
          status: 'checked_in',
          checkIn: '2026-11-18',
          checkOut: '2026-11-20',
        }),
      ],
      { canAssign: true, canMove: true },
    );

    expect(reservationBars(view, '101', 'standard')).toMatchObject([
      { id: 'in-house', tone: 'overstay', start: 0, span: 1 },
    ]);
  });

  it('shows an upgraded booking in its assigned room and clips it to the visible nights', () => {
    const view = calendar(
      [
        booking({
          id: 'upgraded',
          roomId: '201',
          guestName: 'Saraa',
          checkIn: '2026-11-19',
          checkOut: secondDay,
        }),
        booking({ id: 'other-room', roomId: '202', roomTypeId: 'deluxe' }),
        booking({ id: 'departed', roomId: '201', checkIn: '2026-11-19', checkOut: firstDay }),
        booking({ id: 'unassigned-deluxe', roomTypeId: 'deluxe' }),
        booking({ id: 'unassigned-standard' }),
      ],
      { canAssign: true, canMove: true },
    );

    expect(reservationBars(view, '201', 'deluxe')).toEqual([
      {
        id: 'upgraded',
        label: 'Saraa',
        title: 'RS-000001 · Saraa',
        tone: 'confirmed',
        to: '/pms/reservations/upgraded',
        roomAction: 'Change room',
        drag: {
          kind: 'booking',
          id: 'upgraded',
          number: 'RS-000001',
          checkIn: '2026-11-19',
          checkOut: secondDay,
          roomId: '201',
        },
        start: 0,
        span: 1,
      },
    ]);
    expect(reservationBars(view, null, 'deluxe')).toEqual([
      {
        id: 'unassigned-deluxe',
        label: 'RS-000001',
        title: 'RS-000001',
        tone: 'confirmed',
        to: '/pms/reservations/unassigned-deluxe',
        roomAction: 'Assign room',
        drag: {
          kind: 'booking',
          id: 'unassigned-deluxe',
          number: 'RS-000001',
          checkIn: firstDay,
          checkOut: '2026-11-23',
          roomId: null,
        },
        start: 0,
        span: 2,
      },
    ]);
  });

  it('shows a pending booking past its hold deadline as an expired hold', () => {
    const view = calendar(
      [
        booking({ id: 'held', roomId: '101', status: 'pending', heldUntil: bookedAt }),
        booking({
          id: 'expired',
          roomId: '102',
          status: 'pending',
          heldUntil: bookedAt,
          holdExpired: true,
        }),
      ],
      { canAssign: true, canMove: false },
    );

    expect(reservationBars(view, '101', 'standard')[0]?.tone).toBe('pending');
    expect(reservationBars(view, '102', 'standard')[0]).toMatchObject({
      tone: 'hold_expired',
      roomAction: 'Change room',
    });
  });

  it('names the OTA a booking came from in its title', () => {
    const view = calendar(
      [booking({ guestName: 'Saraa', channel: 'ota', ota: 'CTP', roomId: '101' })],
      { canAssign: false, canMove: false },
    );

    expect(reservationBars(view, '101', 'standard')[0]?.title).toBe('RS-000001 · Saraa · Trip.com');
  });

  it('keeps the group name on the bar beside the guest, or alone before one is assigned', () => {
    const view = calendar(
      [
        booking({ id: 'unnamed', roomId: '101', groupId: 'g', groupName: 'Choir' }),
        booking({
          id: 'named',
          roomId: '102',
          groupId: 'g',
          groupName: 'Choir',
          guestName: 'Bold',
        }),
        booking({ id: 'single', roomId: '103', guestName: 'Saraa' }),
      ],
      { canAssign: false, canMove: false },
    );

    const [unnamed] = reservationBars(view, '101', 'standard');
    const [named] = reservationBars(view, '102', 'standard');
    const [single] = reservationBars(view, '103', 'standard');

    expect(unnamed?.label).toBe('Choir');
    expect(unnamed?.title).toContain('Choir');
    expect(named?.label).toBe('Bold · Choir');
    expect(named?.title).toBe('RS-000001 · Bold · Choir');
    expect(single?.label).toBe('Saraa');
    expect(single?.title).toBe('RS-000001 · Saraa');
  });

  it("flags a booking's notes on its bar, and only on its bar", () => {
    const view = calendar(
      [
        booking({ id: 'group-202', roomId: '202', groupId: 'choir' }),
        booking({ id: 'group-203', roomId: '203', groupId: 'choir' }),
        booking({ id: 'plain', roomId: '204' }),
      ],
      { canAssign: false, canMove: false },
      { 'group-202': 'important', 'group-203': 'note' },
    );

    const noteOf = (roomId: string) => reservationBars(view, roomId, 'standard')[0]?.note;

    expect(noteOf('202')).toBe('important');
    expect(noteOf('203')).toBe('note');
    expect(noteOf('204')).toBeUndefined();
  });

  const drags: {
    id: string;
    status: Booking['status'];
    canAssign: boolean;
    canMove: boolean;
    drag: DragSource | undefined;
  }[] = [
    { id: 'r', status: 'pending', canAssign: true, canMove: false, drag: source('booking', 'r') },
    { id: 'r', status: 'confirmed', canAssign: true, canMove: false, drag: source('booking', 'r') },
    { id: 'r', status: 'confirmed', canAssign: false, canMove: true, drag: undefined },
    {
      id: 'in-house',
      status: 'checked_in',
      canAssign: false,
      canMove: true,
      drag: source('stay', 'stay-1'),
    },
    { id: 'in-house', status: 'checked_in', canAssign: true, canMove: false, drag: undefined },
    { id: 'no-stay', status: 'checked_in', canAssign: true, canMove: true, drag: undefined },
    { id: 'r', status: 'checked_out', canAssign: true, canMove: true, drag: undefined },
  ];

  it.each(drags)(
    'gives $id a drag when $status with assignment $canAssign and moves $canMove',
    ({ id, status, canAssign, canMove, drag }) => {
      const view = calendar([booking({ id, status, roomId: '101' })], { canAssign, canMove });

      expect(reservationBars(view, '101', 'standard')[0]?.drag).toEqual(drag);
    },
  );
});
