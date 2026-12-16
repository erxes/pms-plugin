import { enqueueJob } from '@erxes/plugin-sdk';
import { and, eq } from 'drizzle-orm';
import { CHANNEL_PUSH_JOB } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { channelConnections } from '#/db/schema/channels.ts';
import { roomTypes } from '#/db/schema/property.ts';
import { ratePlans } from '#/db/schema/rates.ts';
import { inOrder } from '#/lib/sequence.ts';

/** Events that can change what an OTA should show: rooms left, prices or rules. */
const ARI_EVENTS = [
  'pms.reservation.',
  'pms.inventory_hold.',
  'pms.stay.',
  'pms.room.',
  'pms.maintenance.',
  'pms.property.',
  'pms.room_type.',
  'pms.rate_plan.',
];

/**
 * Changes gather for this long and go out in one push. Channex takes 10 availability and 10
 * restriction calls a minute per property, so six windows a minute leave room for retries.
 */
const WINDOW_MS = 10_000;

/**
 * Queues a push of the connection's changes. Each window has its own key, so a change made
 * while an earlier push runs is never folded into it: it gets the next window's push. Pushes
 * of one connection run one at a time (`pushChannel` locks), each from the latest state.
 */
export const queuePush = (
  tx: Tx,
  orgId: string,
  connectionId: string,
  at = Date.now(),
  retry = 0,
) => {
  const window = Math.floor(at / WINDOW_MS);

  return enqueueJob(tx, {
    orgId,
    name: CHANNEL_PUSH_JOB,
    payload: { connectionId },
    runAt: new Date((window + 1) * WINDOW_MS),
    dedupeKey: `${CHANNEL_PUSH_JOB}:${connectionId}:${window}:${retry}`,
  });
};

const idOf = (payload: Record<string, unknown>, key: string) =>
  typeof payload[key] === 'string' ? payload[key] : null;

const propertyOf = async (tx: Tx, payload: Record<string, unknown>) => {
  const propertyId = idOf(payload, 'propertyId');

  if (propertyId) return propertyId;

  const roomTypeId = idOf(payload, 'roomTypeId');

  if (roomTypeId) {
    const [type] = await tx
      .select({ propertyId: roomTypes.propertyId })
      .from(roomTypes)
      .where(eq(roomTypes.id, roomTypeId));

    return type?.propertyId ?? null;
  }

  const ratePlanId = idOf(payload, 'ratePlanId');

  if (!ratePlanId) return null;

  const [plan] = await tx
    .select({ propertyId: ratePlans.propertyId })
    .from(ratePlans)
    .where(eq(ratePlans.id, ratePlanId));

  return plan?.propertyId ?? null;
};

/** Called for every event PMS publishes: queues a push for each OTA connection it touches. */
export const ariChanged = async (
  tx: Tx,
  event: { orgId: string; type: string; payload: Record<string, unknown> },
) => {
  if (!ARI_EVENTS.some((prefix) => event.type.startsWith(prefix))) return;

  const propertyId = await propertyOf(tx, event.payload);

  if (!propertyId) return;

  const connections = await tx
    .select({ id: channelConnections.id })
    .from(channelConnections)
    .where(
      and(eq(channelConnections.propertyId, propertyId), eq(channelConnections.status, 'active')),
    );

  await inOrder(connections, (connection) => queuePush(tx, event.orgId, connection.id));
};
