import type { ReservationDetail } from '~/lib/api.ts';
import { ORPCError } from '@orpc/client';
import { z } from 'zod';

export const stayIdOf = (reservation: ReservationDetail) => reservation.stay?.id ?? '';

export const detailsMissing = (error: unknown) =>
  error instanceof ORPCError && error.code === 'GUEST_DETAILS_MISSING';

const BalanceDue = z.object({ balance: z.number(), folioId: z.string() });

export const balanceDueOf = (error: unknown) =>
  error instanceof ORPCError && error.code === 'BALANCE_DUE'
    ? (BalanceDue.safeParse(error.data).data ?? null)
    : null;
