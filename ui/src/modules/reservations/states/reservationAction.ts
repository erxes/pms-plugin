import { atom } from 'jotai';
import type { ReservationAction } from '@/reservations/types/changes.ts';

export const reservationActionState = atom<{
  reservationId: string;
  action: ReservationAction;
} | null>(null);
