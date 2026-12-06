/** The status staff see: a pending booking past its hold deadline shows as `hold_expired`. */
export const shownStatus = ({ status, holdExpired }: { status: string; holdExpired: boolean }) =>
  holdExpired ? 'hold_expired' : status;
