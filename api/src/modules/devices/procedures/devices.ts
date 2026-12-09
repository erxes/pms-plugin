import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { PUSH_LOCALES, PUSH_PLATFORMS } from '#/db/schema/pushDevices.ts';
import { signedInChanges } from '#/orpc.ts';
import { registerDevice, unregisterDevice } from '../services/devices.ts';

const Token = z
  .string()
  .max(200)
  .regex(/^ExponentPushToken\[[^\]]+\]$/);

const Done = z.object({ ok: z.literal(true) });

// Personal, so any signed-in member may, even on a read-only plan, but they are writes.
const register = signedInChanges
  .route({
    summary: "Save the member's phone to receive push notices; a phone moves to its latest member",
  })
  .input(z.object({ token: Token, platform: z.enum(PUSH_PLATFORMS), locale: z.enum(PUSH_LOCALES) }))
  .output(Done)
  .handler(async ({ input, context: { member } }) => {
    await withOrg(member.orgId, (tx) =>
      registerDevice(tx, { ...input, orgId: member.orgId, userId: member.userId }),
    );

    return { ok: true as const };
  });

const unregister = signedInChanges
  .route({ summary: "Stop push notices to the member's phone" })
  .input(z.object({ token: Token }))
  .output(Done)
  .handler(async ({ input, context: { member } }) => {
    await withOrg(member.orgId, (tx) => unregisterDevice(tx, member.userId, input.token));

    return { ok: true as const };
  });

export const deviceProcedures = { register, unregister };
