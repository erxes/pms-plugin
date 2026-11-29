import { useQuery } from '@tanstack/react-query';
import { orpc } from '~/orpc.ts';

export const useChannel = (id: string) =>
  useQuery(orpc.channel.get.queryOptions({ input: { id } }));

/** What the OTAs get of a property, with what it still lacks. */
export const useListingPack = (propertyId: string) =>
  useQuery(orpc.channelListing.pack.queryOptions({ input: { propertyId } }));
