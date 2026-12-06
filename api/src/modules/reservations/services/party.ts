import type { PluginMember } from '@erxes/plugin-sdk';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { reservationGuests } from '#/db/schema/reservations.ts';
import {
  addGuestNotes,
  GuestRef,
  type Linked,
  resolveGuests,
  saveLinks,
} from '#/modules/guests/link.ts';
import { Id } from '#/lib/validation.ts';

export const People = z.object({
  customerId: Id.nullable().default(null),
  guests: z.array(GuestRef).max(20).default([]),
});

export interface Party {
  booker: Linked | null;
  guests: Linked[];
}

export const resolveParty = async (
  member: PluginMember,
  people: z.infer<typeof People>,
): Promise<Party> => {
  const guests = await resolveGuests(member, people.guests);

  const [named] = people.customerId
    ? await resolveGuests(member, [{ customerId: people.customerId }])
    : [];

  return { booker: named ?? guests[0] ?? null, guests };
};

export const linkGuests = async (
  tx: Tx,
  member: PluginMember,
  party: { reservationId: string; guests: Linked[]; hasPrimary: boolean },
) => {
  if (!party.guests.length) return;

  await saveLinks(tx, member.orgId, party.guests);
  await addGuestNotes(tx, member, party.guests);
  await tx
    .insert(reservationGuests)
    .values(
      party.guests.map(({ customerId }, index) => ({
        orgId: member.orgId,
        reservationId: party.reservationId,
        customerId,
        isPrimary: !party.hasPrimary && index === 0,
      })),
    )
    .onConflictDoNothing();
};
