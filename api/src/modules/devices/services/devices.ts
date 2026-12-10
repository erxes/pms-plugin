import { and, eq, inArray } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import type { PUSH_LOCALES, PUSH_PLATFORMS } from '#/db/schema/pushDevices.ts';
import { pushDevices } from '#/db/schema/pushDevices.ts';

export type PushDevice = {
  orgId: string;
  userId: string;
  token: string;
  platform: (typeof PUSH_PLATFORMS)[number];
  locale: (typeof PUSH_LOCALES)[number];
};

/** Saves the phone for `userId`, taking it from whoever held it before. */
export const registerDevice = (tx: Tx, device: PushDevice) =>
  tx
    .insert(pushDevices)
    .values(device)
    .onConflictDoUpdate({
      target: [pushDevices.orgId, pushDevices.token],
      set: {
        userId: device.userId,
        platform: device.platform,
        locale: device.locale,
        lastSeenAt: new Date(),
      },
    });

/** Drops the phone, only if `userId` holds it. */
export const unregisterDevice = (tx: Tx, userId: string, token: string) =>
  tx.delete(pushDevices).where(and(eq(pushDevices.userId, userId), eq(pushDevices.token, token)));

/** The phones of these members, with the language each shows notices in. */
export const devicesOf = (orgId: string, userIds: string[]) =>
  userIds.length === 0
    ? Promise.resolve([])
    : withOrg(orgId, (tx) =>
        tx
          .select({
            token: pushDevices.token,
            userId: pushDevices.userId,
            locale: pushDevices.locale,
          })
          .from(pushDevices)
          .where(inArray(pushDevices.userId, userIds)),
      );

/** Drops tokens Expo said it no longer delivers to. */
export const forgetDevices = async (orgId: string, tokens: string[]) => {
  if (tokens.length === 0) return;

  await withOrg(orgId, (tx) => tx.delete(pushDevices).where(inArray(pushDevices.token, tokens)));
};
