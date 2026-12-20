import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { CHANNEL_PUSH_JOB, CHANNEL_PUSH_RETRY } from '#/core.ts';
import { type Tx, lockKey, withOrg } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import {
  type ARI_KINDS,
  type AriValue,
  type MESSAGE_KINDS,
  type MESSAGE_RESULTS,
  channelConnections,
} from '#/db/schema/channels.ts';
import { CHANNEL_ACTOR } from '#/lib/actors.ts';
import { todayIn } from '#/lib/dates.ts';
import { loadProperty } from '#/modules/properties/procedures/properties.ts';
import { logger } from '#/runtime/logger.ts';
import { type Account, ChannelError, type PushAnswer, type Refusal } from '../adapter.ts';
import { ADAPTERS } from '../adapters.ts';
import { type AccountRow, accountOf, reportState } from './accounts.ts';
import { type Ari, type Cell, changedAri, desiredAri, forgetAri, saveAri } from './ari.ts';
import { runsOf } from './runs.ts';
import { type ConnectionRow, connectionAt } from './connections.ts';
import { queuePush } from './hook.ts';
import { logMessage } from './messages.ts';
import { summary } from '#/manifest/summaries.ts';

const PushJob = z.object({ connectionId: z.string().min(1) });

/** Every night is sent again at least this often, in case the channel manager lost some. */
const FULL_EVERY_MS = 24 * 60 * 60 * 1000;

/** Seconds to wait before the `failures`th retry: doubling from the first wait to the longest. */
export const pushBackoff = (failures: number) =>
  Math.min(CHANNEL_PUSH_RETRY.delay * 2 ** (failures - 1), CHANNEL_PUSH_RETRY.maxDelay);

interface Sent {
  kind: (typeof MESSAGE_KINDS)[number];
  result: (typeof MESSAGE_RESULTS)[number];
  status: number | null;
  error: string | null;
  retryAfter: number | null;
  taskId: string | null;
  refusals: Refusal[];
}

const sentOf = (error: ChannelError): Sent => ({
  kind: 'setup',
  result: error.result,
  status: error.status,
  error: error.message,
  retryAfter: error.retryAfter,
  taskId: null,
  refusals: [],
});

const attempt = async (kind: Sent['kind'], call: () => Promise<PushAnswer>): Promise<Sent> => {
  try {
    const { taskId, refusals } = await call();
    const result = refusals.length ? 'warning' : 'ok';

    return { kind, result, status: 200, error: null, retryAfter: null, taskId, refusals };
  } catch (error) {
    if (error instanceof ChannelError) return { ...sentOf(error), kind };

    throw error;
  }
};

const failed = (sent: Sent | null) =>
  sent !== null && sent.result !== 'ok' && sent.result !== 'warning';

interface Push {
  tx: Tx;
  orgId: string;
  connection: ConnectionRow;
}

/** Sends one kind of change and records what happened; null when nothing changed. */
const send = async <Value extends AriValue, Run>(
  { tx, orgId, connection }: Push,
  kind: (typeof ARI_KINDS)[number],
  cells: Cell<Value>[],
  runs: Run[],
  call: (runs: Run[]) => Promise<PushAnswer>,
) => {
  if (cells.length === 0) return null;

  const started = Date.now();

  const sent = await attempt(kind === 'availability' ? 'availability' : 'restrictions', () =>
    call(runs),
  );

  await logMessage(tx, orgId, connection.id, {
    kind: sent.kind,
    result:
      sent.result === 'retry' && connection.pushFailures + 1 >= CHANNEL_PUSH_RETRY.attempts
        ? 'dead'
        : sent.result,
    httpStatus: sent.status,
    summary: `${cells.length} nights in ${runs.length} runs`,
    error: sent.error,
    externalId: sent.taskId,
    cells: cells.length,
    durationMs: Date.now() - started,
    payload: { runs, refusals: sent.refusals },
  });

  if (!failed(sent)) await saveAri(tx, { orgId, connectionId: connection.id }, kind, cells);

  return sent;
};

/** Rooms first, then prices: the first failure stops the push and is returned. */
const sendAll = async (
  push: Push,
  adapter: AccountRow['adapter'],
  account: Account,
  currency: string,
  changed: Ari,
) => {
  const channel = ADAPTERS[adapter];
  const { externalId } = push.connection;

  const availability = await send(
    push,
    'availability',
    changed.availability,
    runsOf(changed.availability, (cell) => cell.value),
    (runs) => channel.pushAvailability(account, externalId, runs),
  );

  if (availability && failed(availability)) return availability;

  // Only the fields that changed, so a new price doesn't resend every restriction.
  const rates = await send(
    push,
    'rate',
    changed.rates,
    runsOf(changed.rates, (cell) => cell.changes ?? cell.value),
    (runs) => channel.pushRates(account, externalId, currency, runs),
  );

  return rates && failed(rates) ? rates : null;
};

/** A push that got through clears the error; a failing connection sells again. */
const succeeded = (push: Push, startedAt: Date, full: boolean) =>
  push.tx
    .update(channelConnections)
    .set({
      syncedAt: startedAt,
      errorSince: null,
      lastError: null,
      closeoutAlerted: false,
      pushFailures: 0,
      pushRetryAt: null,
      ...(push.connection.status === 'failing' ? { status: 'active' as const } : {}),
      ...(full ? { fullSyncAt: startedAt } : {}),
    })
    .where(eq(channelConnections.id, push.connection.id));

/**
 * Keeps the first failure's time, so reconcile can call the connection failing after 30
 * minutes, and counts the failures in a row. A push the channel manager asks to send again is
 * queued with a doubling wait; at the limit it is logged dead and the connection is failing
 * until a member syncs it again. A refused key makes it failing at once: no retry will get through.
 */
const fell = async (push: Push, sent: Sent, propertyName: string) => {
  const { tx, orgId, connection } = push;
  const error = sent.error ?? sent.result;
  const failures = sent.result === 'retry' ? connection.pushFailures + 1 : 0;
  const retry = sent.result === 'retry' && failures < CHANNEL_PUSH_RETRY.attempts;
  const dead = sent.result === 'retry' && !retry;
  const terminal = sent.result === 'unauthorized' || dead;
  const failing = terminal && connection.status === 'active';
  const alert = terminal && connection.status === 'paused' && !connection.closeoutAlerted;

  const retryAt = retry
    ? new Date(Date.now() + Math.max(sent.retryAfter ?? 0, pushBackoff(failures)) * 1000)
    : null;

  logger.warn(
    { orgId, connectionId: connection.id, result: sent.result, failures, error },
    'channel push failed',
  );

  await tx
    .update(channelConnections)
    .set({
      errorSince: connection.errorSince ?? new Date(),
      lastError: error,
      closeoutAlerted: connection.closeoutAlerted || alert,
      pushFailures: failures,
      pushRetryAt: retryAt,
      ...(failing ? { status: 'failing' as const } : {}),
    })
    .where(eq(channelConnections.id, connection.id));

  if (retryAt) await queuePush(tx, orgId, connection.id, retryAt.getTime(), failures);

  if (failing || alert) {
    await publishEvent(tx, {
      orgId,
      propertyId: connection.propertyId,
      type: 'pms.channel.failing',
      entityType: 'channel',
      entityId: connection.id,
      payload: { connectionId: connection.id, propertyId: connection.propertyId, error },
      summary: dead
        ? summary(
            '{{property}}: PMS stopped sending to the channel manager after {{failures}} failed tries',
            { property: propertyName, failures },
          )
        : summary("{{property}}: the channel manager refused PMS's key", {
            property: propertyName,
          }),
      actorUserId: CHANNEL_ACTOR,
    });
  }

  return failing || alert;
};

/** A key missing from the vault fails the push like a refused key; anything else is retried. */
const keyGone = (error: unknown) => {
  if (error instanceof ORPCError && error.code === 'NO_CHANNEL_ACCOUNT') {
    return new ChannelError(error.message, 'unauthorized');
  }

  throw error;
};

interface Pushed {
  cells: number;
  /** The connection's state changed, so core's integration tile needs the new one. */
  changed: boolean;
}

const pushLocked = async (
  tx: Tx,
  orgId: string,
  connectionId: string,
  account: Account | ChannelError,
): Promise<Pushed> => {
  await lockKey(tx, orgId, `${CHANNEL_PUSH_JOB}:${connectionId}`);

  const current = await connectionAt(tx, connectionId);

  if (
    !current ||
    current.connection.status === 'mapping' ||
    (current.connection.pushRetryAt && current.connection.pushRetryAt.getTime() > Date.now()) ||
    current.connection.pushFailures >= CHANNEL_PUSH_RETRY.attempts
  )
    return { cells: 0, changed: false };

  const { connection } = current;
  const push = { tx, orgId, connection };
  const property = await loadProperty(tx, connection.propertyId);

  if (account instanceof ChannelError) {
    return { cells: 0, changed: await fell(push, sentOf(account), property.name) };
  }

  const startedAt = new Date();
  const today = todayIn(property.timezone);

  const full =
    connection.fullSyncAt === null ||
    startedAt.getTime() - connection.fullSyncAt.getTime() >= FULL_EVERY_MS;

  await forgetAri(tx, connectionId, full ? undefined : today);

  const changed = await changedAri(
    tx,
    connectionId,
    today,
    await desiredAri(tx, connection, today),
  );

  const failure = await sendAll(push, current.account.adapter, account, property.currency, changed);

  if (failure) return { cells: 0, changed: await fell(push, failure, property.name) };

  await succeeded(push, startedAt, full);

  return {
    cells: changed.availability.length + changed.rates.length,
    changed: connection.status === 'failing' || connection.closeoutAlerted,
  };
};

/**
 * The `channel_push` job: what changed for one connection, to its channel manager. Pushes of
 * a connection run one at a time, each from the state when it starts.
 */
export const pushChannel = async (orgId: string, payload: Record<string, unknown>) => {
  const { connectionId } = PushJob.parse(payload);
  const found = await withOrg(orgId, (tx) => connectionAt(tx, connectionId));

  if (!found || found.connection.status === 'mapping') return 0;

  const account = await accountOf(orgId, found.account).catch(keyGone);
  const pushed = await withOrg(orgId, (tx) => pushLocked(tx, orgId, connectionId, account));

  if (pushed.changed) await reportState(orgId, found.account.adapter);

  return pushed.cells;
};
