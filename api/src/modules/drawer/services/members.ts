import { z } from 'zod';
import { core } from '#/core.ts';
import { memberIdBatches } from '#/lib/actors.ts';
import { inOrder } from '#/lib/sequence.ts';
import { logger } from '#/runtime/logger.ts';

export const DrawerMember = z.object({ id: z.string(), name: z.string() });

export const shiftSigners = (
  shift: { holderId: string; submittedBy: string | null; acceptedBy: string | null } | null,
) => (shift ? [shift.holderId, shift.submittedBy, shift.acceptedBy] : []);

/** Resolve only the people on the authorized drawer record, after releasing its database lock. */
export const drawerMembers = async (orgId: string, actors: (string | null)[]) => {
  const ids = [...new Set(actors.filter((id) => id !== null))];
  const members: z.infer<typeof DrawerMember>[] = [];

  try {
    await inOrder(memberIdBatches(ids), async (batch) => {
      const { data } = await core
        .forOrg(orgId)
        .users.list({ ids: batch.join(','), limit: batch.length });

      for (const user of data) {
        const name =
          user.fullName ||
          [user.firstName, user.lastName].filter(Boolean).join(' ') ||
          user.username;

        if (name && batch.includes(user.id)) members.push({ id: user.id, name });
      }
    });
  } catch (err) {
    logger.warn({ err, orgId }, 'Reception drawer member names unavailable');
  }

  return members;
};
