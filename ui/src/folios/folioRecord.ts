import { useQuery } from '@tanstack/react-query';
import type { TRecordContacts } from 'erxes-ui';
import { orpc } from '../orpc.ts';

export const useFolio = (id: string) => useQuery(orpc.folio.get.queryOptions({ input: { id } }));

export const folioContacts = (id: string) => ({
  queryKey: [...orpc.folio.get.queryKey({ input: { id } }), 'contacts'],
  queryFn: async ({ signal }: { signal: AbortSignal }): Promise<TRecordContacts> => {
    const folio = await orpc.folio.get.call({ id }, { signal });

    return { customerIds: folio.customerId ? [folio.customerId] : [], companyIds: [] };
  },
});
