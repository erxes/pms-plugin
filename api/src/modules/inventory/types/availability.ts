import { z } from 'zod';
import type { RoomTypeRow } from '#/modules/inventory/availability.ts';

export interface NightsQuery {
  propertyId: string;
  from: string;
  to: string;
  roomTypeIds?: string[];
  exceptReservationId?: string | null;
  exceptHoldId?: string | null;
}

/** One room type on one night: its rooms and how many are blocked, sold, held and free. */
export const Night = z.object({
  roomTypeId: z.string(),
  night: z.string(),
  total: z.int(),
  blocked: z.int(),
  sold: z.int(),
  held: z.int(),
  available: z.int(),
});

export type Night = z.infer<typeof Night>;

export interface RoomTypeWanted {
  propertyId: string;
  roomType: Pick<RoomTypeRow, 'id' | 'name'>;
  checkIn: string;
  checkOut: string;
  exceptReservationId?: string | null;
  exceptHoldId?: string | null;
}

export interface RoomsLeft {
  propertyId: string;
  roomType: Pick<RoomTypeRow, 'id' | 'name'>;
  from: string;
  to: string | null;
}

export interface RoomWanted {
  room: { id: string; number: string; sellable: boolean };
  checkIn: string;
  checkOut: string;
  originalCheckIn?: string;
  exceptReservationId?: string | null;
}
