import { z } from 'zod';
import { config } from '#/config.ts';
import { inOrder } from '#/lib/sequence.ts';
import { logger } from '#/runtime/logger.ts';
import { devicesOf, forgetDevices } from '#/modules/devices/services/devices.ts';

const EXPO_URL = 'https://exp.host/--/api/v2/push/send';

/** Expo takes at most this many messages in a request. */
const BATCH = 100;

const TIMEOUT_MS = 15_000;

export interface PushNotice {
  title: string;
  body?: string;
  data: { kind: string; entityType: string; entityId: string; propertyId: string };
}

const Tickets = z.object({
  data: z.array(
    z.object({
      status: z.string(),
      details: z.object({ error: z.string().optional() }).optional(),
    }),
  ),
});

const sendBatch = async (messages: { to: string }[]) => {
  const response = await fetch(EXPO_URL, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Accept: 'application/json',
      ...(config.expoAccessToken ? { Authorization: `Bearer ${config.expoAccessToken}` } : {}),
    },
    body: JSON.stringify(messages),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

  if (!response.ok) throw new Error(`Expo answered ${response.status}`);

  const { data } = Tickets.parse(await response.json());

  return messages.flatMap(({ to }, index) =>
    data[index]?.status === 'error' && data[index].details?.error === 'DeviceNotRegistered'
      ? [to]
      : [],
  );
};

/**
 * Pushes the notice to the phones of these members, and forgets the phones Expo no longer knows.
 * Never throws: the notification in core is the record, a failed push only gets logged.
 */
export const pushNotice = async (orgId: string, userIds: string[], notice: PushNotice) => {
  try {
    const devices = await devicesOf(orgId, userIds);
    const gone: string[] = [];

    const batches = Array.from({ length: Math.ceil(devices.length / BATCH) }, (_, index) =>
      devices.slice(index * BATCH, (index + 1) * BATCH),
    );

    await inOrder(batches, async (batch) => {
      const messages = batch.map(({ token }) => ({
        to: token,
        title: notice.title,
        body: notice.body,
        data: notice.data,
        sound: 'default',
        priority: 'high',
      }));

      // One failed batch must not keep the phones in the others from the notice.
      await sendBatch(messages).then(
        (unregistered) => gone.push(...unregistered),
        (error: unknown) => {
          logger.warn(
            { err: error, orgId, notice: notice.data.kind, count: batch.length },
            'push failed',
          );
        },
      );
    });

    await forgetDevices(orgId, gone);
  } catch (error) {
    logger.warn(
      { err: error, orgId, notice: notice.data.kind, count: userIds.length },
      'push failed',
    );
  }
};
