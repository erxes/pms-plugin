import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { count, eq, sql } from 'drizzle-orm';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import type { CHANNEL_ADAPTERS } from '#/db/schema/channels.ts';
import { channelAccounts, channelConnections } from '#/db/schema/channels.ts';
import { fail, found } from '#/lib/errors.ts';
import { logger } from '#/runtime/logger.ts';
import { type Account, ChannelError } from '../adapter.ts';
import { ADAPTERS } from '../adapters.ts';

type Adapter = (typeof CHANNEL_ADAPTERS)[number];

export const accountColumns = {
  id: channelAccounts.id,
  adapter: channelAccounts.adapter,
  environment: channelAccounts.environment,
  secretId: channelAccounts.secretId,
  hint: channelAccounts.hint,
  verifiedAt: channelAccounts.verifiedAt,
};

export type AccountRow = Awaited<ReturnType<typeof loadAccount>>;

/** The organisation's account at `adapter`, or `NO_CHANNEL_ACCOUNT` when its key isn't saved. */
export const loadAccount = async (tx: Tx, adapter: Adapter) => {
  const [row] = await tx
    .select(accountColumns)
    .from(channelAccounts)
    .where(eq(channelAccounts.adapter, adapter));

  if (!row) {
    throw fail('NO_CHANNEL_ACCOUNT', 'Save the channel manager’s API key first');
  }

  return row;
};

const keyGone = (error: unknown): never => {
  if (error instanceof ORPCError && error.code === 'NOT_FOUND') {
    throw fail('NO_CHANNEL_ACCOUNT', 'The channel manager’s API key is gone: save it again');
  }

  return passCoreError('the vault')(error);
};

/** The key core's vault holds for `row`, ready for its adapter. Read outside a transaction. */
export const accountOf = async (orgId: string, row: AccountRow): Promise<Account> => {
  const { value } = await core.forOrg(orgId).secrets.read({ id: row.secretId }).catch(keyGone);

  return { environment: row.environment, key: value };
};

/** A channel manager's failure as the member's error: its key refused, it down, or it refusing. */
const refusal = (error: unknown) => {
  if (!(error instanceof ChannelError)) return error;

  if (error.result === 'unauthorized') {
    return fail('CHANNEL_KEY_REFUSED', 'The channel manager refused the API key');
  }

  if (error.result === 'retry') {
    return fail('CHANNEL_DOWN', `The channel manager did not answer: ${error.message}`);
  }

  return fail('CHANNEL_REFUSED', error.message, { reason: error.message });
};

/** `call`, with a channel manager's failure turned into the member's error. */
export const asked = async <T>(call: Promise<T>) => {
  try {
    return await call;
  } catch (error) {
    throw refusal(error);
  }
};

const missingSecret = (error: unknown) => error instanceof ORPCError && error.code === 'NOT_FOUND';

/** Keeps `key` in the vault: in the secret `secretId` names when there is one, else a new one. */
const keep = async (orgId: string, secretId: string | null, key: string) => {
  const secrets = core.forOrg(orgId).secrets;

  if (secretId) {
    const kept = await secrets.replace({ id: secretId, value: key }).catch((error: unknown) => {
      if (missingSecret(error)) return null;

      return passCoreError('the vault')(error);
    });

    if (kept) return kept.id;
  }

  const { id } = await secrets.save({ value: key }).catch(passCoreError('the vault'));

  return id;
};

/**
 * Checks `account` with the channel manager, then keeps its key in core's vault and the
 * account in PMS: the key is never stored here, only its last four characters to tell it by.
 */
export const saveAccount = async (
  orgId: string,
  userId: string,
  input: Account & { adapter: Adapter },
) => {
  await asked(ADAPTERS[input.adapter].properties(input));

  const existing = await withOrg(orgId, async (tx) => {
    const [row] = await tx
      .select({ secretId: channelAccounts.secretId })
      .from(channelAccounts)
      .where(eq(channelAccounts.adapter, input.adapter));

    return row;
  });

  const secretId = await keep(orgId, existing?.secretId ?? null, input.key);

  const fields = {
    environment: input.environment,
    secretId,
    hint: input.key.slice(-4),
    verifiedAt: new Date(),
  };

  return withOrg(orgId, async (tx) => {
    const [row] = await tx
      .insert(channelAccounts)
      .values({ orgId, adapter: input.adapter, createdBy: userId, ...fields })
      .onConflictDoUpdate({
        target: [channelAccounts.orgId, channelAccounts.adapter],
        set: fields,
      })
      .returning(accountColumns);

    return found(row, 'channel_account');
  });
};

const stateOf = async (tx: Tx, adapter: Adapter) => {
  const [account] = await tx
    .select({ id: channelAccounts.id })
    .from(channelAccounts)
    .where(eq(channelAccounts.adapter, adapter));

  if (!account) return { state: 'not-set-up' as const, count: null };

  const rows = await tx
    .select({
      status: channelConnections.status,
      connections: count(),
      alert: sql<boolean>`bool_or(${channelConnections.closeoutAlerted})`,
    })
    .from(channelConnections)
    .where(eq(channelConnections.accountId, account.id))
    .groupBy(channelConnections.status);

  const of = (status: string) => rows.find((row) => row.status === status)?.connections ?? 0;

  if (of('failing') || rows.some((row) => row.alert))
    return { state: 'attention' as const, count: of('active') };

  if (of('active')) return { state: 'connected' as const, count: of('active') };

  return { state: 'ready' as const, count: null };
};

/**
 * Tells core where the organisation's channel manager stands, for its tile in Settings ›
 * Integrations. A tile is only shown, so core not answering is logged, not thrown.
 */
export const reportState = async (orgId: string, adapter: Adapter = 'channex') => {
  const { state, count: connected } = await withOrg(orgId, (tx) => stateOf(tx, adapter));

  await core.reportIntegration(orgId, adapter, state, connected).catch((error: unknown) => {
    logger.warn({ err: error, orgId, adapter, state }, 'integration state not reported');
  });
};
