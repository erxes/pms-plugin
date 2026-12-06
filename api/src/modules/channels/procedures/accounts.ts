import { forPeople } from '@erxes/core-contract';
import { eq } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { CHANNEL_ADAPTERS, CHANNEL_ENVIRONMENTS, channelAccounts } from '#/db/schema/channels.ts';
import { acrossProperties } from '#/modules/access/scope.ts';
import { callsCore, reads } from '#/orpc.ts';
import { reportState, saveAccount } from '../services/accounts.ts';
import { refuseSupport } from '../services/member.ts';

const Adapter = z.enum(CHANNEL_ADAPTERS);

const ChannelAccount = createSelectSchema(channelAccounts).pick({
  id: true,
  adapter: true,
  environment: true,
  hint: true,
  verifiedAt: true,
});

const account = reads(PERMISSIONS.channelView)
  .route({
    summary: 'The channel manager account PMS sells through, or null before its key is saved',
  })
  .input(z.object({ adapter: Adapter.default('channex') }))
  .output(ChannelAccount.nullable())
  .handler(async ({ input, context: { tx } }) => {
    const [row] = await tx
      .select({
        id: channelAccounts.id,
        adapter: channelAccounts.adapter,
        environment: channelAccounts.environment,
        hint: channelAccounts.hint,
        verifiedAt: channelAccounts.verifiedAt,
      })
      .from(channelAccounts)
      .where(eq(channelAccounts.adapter, input.adapter));

    return row ?? null;
  });

const saveKey = callsCore(PERMISSIONS.channelManage)
  .use(acrossProperties)
  .route({
    summary: 'Check an API key with the channel manager and keep it in core’s vault',
    spec: forPeople,
  })
  .input(
    z.object({
      adapter: Adapter.default('channex'),
      environment: z.enum(CHANNEL_ENVIRONMENTS),
      key: z.string().trim().min(8).max(2000),
    }),
  )
  .output(ChannelAccount)
  .handler(async ({ input, context: { member } }) => {
    refuseSupport(member, 'save a channel manager’s key');

    const saved = await saveAccount(member.orgId, member.userId, input);

    await withOrg(member.orgId, (tx) =>
      recordAudit(tx, {
        orgId: member.orgId,
        userId: member.userId,
        action: 'pms.channel.key_saved',
        targetType: 'channel',
        targetId: saved.id,
        targetLabel: input.adapter,
        changes: { environment: input.environment, hint: saved.hint },
      }),
    );

    await reportState(member.orgId, input.adapter);

    return saved;
  });

export const accountProcedures = { account, saveKey };
