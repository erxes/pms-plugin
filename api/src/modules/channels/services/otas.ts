import { eq } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { channelConnections } from '#/db/schema/channels.ts';
import { found } from '#/lib/errors.ts';
import type { Account, ChannelAdapter } from '../adapter.ts';
import { ADAPTERS } from '../adapters.ts';
import { accountOf, asked } from './accounts.ts';
import { connectionAt, detailOf } from './connections.ts';

export const activeChannelCodes = async (
  adapter: ChannelAdapter,
  account: Account,
  externalId: string,
) => {
  const channels = await asked(adapter.channels(account, externalId));

  const codes = channels.filter((channel) => channel.active).map(({ code }) => code);

  return [...new Set(codes)].toSorted();
};

export const refreshChannelList = async (orgId: string, id: string) => {
  const link = await withOrg(orgId, (tx) => connectionAt(tx, id));
  const { account, connection } = found(link ?? undefined, 'channel_connection');
  const key = await accountOf(orgId, account);
  const channels = await activeChannelCodes(ADAPTERS[account.adapter], key, connection.externalId);

  return withOrg(orgId, async (tx) => {
    await tx.update(channelConnections).set({ channels }).where(eq(channelConnections.id, id));

    return detailOf(tx, id);
  });
};
