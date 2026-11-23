import type { ReservationDetail } from '~/lib/api.ts';

export type ReservationAction = 'checkIn' | 'checkOut' | 'noShow' | 'room' | 'move';

export interface FormProps {
  reservation: ReservationDetail;
  done: () => void;
}
