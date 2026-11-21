import type { RoomTypeRow } from '#/modules/inventory/availability.ts';

export interface NightsQuery {
  propertyId: string;
  from: string;
  to: string;
  roomTypeIds?: string[];
  exceptReservationId?: string | null;
  exceptHoldId?: string | null;
}

export interface Night {
  roomTypeId: string;
  night: string;
  total: number;
  blocked: number;
  sold: number;
  held: number;
  available: number;
}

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
