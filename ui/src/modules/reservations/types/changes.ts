import type { ReservationDetail } from '~/lib/api.ts';

export interface FormProps {
  reservation: ReservationDetail;
  done: () => void;
}
