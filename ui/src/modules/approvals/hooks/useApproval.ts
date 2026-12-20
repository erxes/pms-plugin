import { useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';

export const useApproval = (id: string) =>
  useQuery(orpc.approval.get.queryOptions({ input: { id } }));
