import type { RoomPlan } from '@/reservations/utils/groupRoomPlan.ts';

/** A group line's price for the dates, as its rate reports it. */
export interface GroupQuote {
  roomTypeId: string;
  roomType: string;
  ratePlan: string;
  amount: number;
  currency: string;
  depositPercent: number;
  /** Rooms of this type free for the dates and occupancy. */
  available: number;
}

/**
 * One line of the group being booked: `quantity` rooms of one type, rate and occupancy; a line
 * for one room may name it (`roomId`).
 */
export type DraftLine = RoomPlan & { id: string; children: number; roomId?: string | null };

export type LineChange = Partial<
  Pick<DraftLine, 'adults' | 'children' | 'quantity' | 'roomId' | 'roomTypeId'>
>;
