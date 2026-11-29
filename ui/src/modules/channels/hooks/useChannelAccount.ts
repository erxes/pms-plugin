import { useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';

/** The organisation's Channex account, or null before its key is saved. */
export const useChannelAccount = () => useQuery(orpc.channel.account.queryOptions({ input: {} }));
