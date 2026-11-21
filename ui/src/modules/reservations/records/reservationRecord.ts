import type { TRecordContacts } from 'erxes-ui';
import { orpc } from '~/orpc.ts';

export const reservationContacts = (id: string) => ({
  queryKey: [...orpc.reservation.get.queryKey({ input: { id } }), 'contacts'],
  queryFn: async ({ signal }: { signal: AbortSignal }): Promise<TRecordContacts> => {
    const reservation = await orpc.reservation.get.call({ id }, { signal });
    const ids = reservation.guests.map((guest) => guest.customerId);

    if (reservation.customerId) ids.unshift(reservation.customerId);

    return { customerIds: [...new Set(ids)], companyIds: [] };
  },
});
