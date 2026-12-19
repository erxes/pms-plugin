import type { DayRange } from '~/components/DateRows.tsx';
import type { ReservationDetail } from '~/lib/api.ts';

export type ReservationAction = 'checkIn' | 'checkOut' | 'noShow' | 'room' | 'move' | 'stay';

export interface FormProps {
  reservation: ReservationDetail;
  done: () => void;
}

/** The stay a Change stay form is editing, as typed so far. */
export interface StayDraft extends DayRange {
  adults: number;
  children: number;
}
