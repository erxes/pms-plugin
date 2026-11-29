import { useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';

export const useChannelBooking = (id: string) =>
  useQuery(orpc.channelBooking.get.queryOptions({ input: { id } }));
