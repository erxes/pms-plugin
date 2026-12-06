import { expect, it } from 'vite-plus/test';
import { shownStatus } from '@/reservations/utils/holdStatus.ts';

it.each([
  [{ status: 'pending', holdExpired: false }, 'pending'],
  [{ status: 'pending', holdExpired: true }, 'hold_expired'],
  [{ status: 'confirmed', holdExpired: false }, 'confirmed'],
  [{ status: 'checked_in', holdExpired: false }, 'checked_in'],
])('shows %o as %s', (reservation, status) => {
  expect(shownStatus(reservation)).toBe(status);
});
