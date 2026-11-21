import { useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';

export const useFolio = (id: string) => useQuery(orpc.folio.get.queryOptions({ input: { id } }));
