import type { PluginMember } from '@erxes/plugin-sdk';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { rooms } from '#/db/schema/property.ts';
import { fail } from '#/lib/errors.ts';
import { lockRoomTypes } from '#/modules/inventory/availability.ts';
import { assertPlanRoom } from '#/modules/access/services/limits.ts';

export const RoomNumber = z.string().trim().min(1).max(30);

export const RoomNumbers = z.array(RoomNumber).min(1).max(200);

interface Place {
  propertyId: string;
  roomTypeId: string;
  building?: string;
  floor?: string;
  sellable?: boolean;
}

/** Adds rooms of one room type by number; refuses the whole batch on a repeated or taken number. */
export const addRooms = async (tx: Tx, member: PluginMember, place: Place, numbers: string[]) => {
  const seen = new Set<string>();

  for (const number of numbers) {
    const key = number.toLowerCase();

    if (seen.has(key)) throw fail('BATCH_TAKEN', 'Duplicate room number', { value: number });

    seen.add(key);
  }

  await lockRoomTypes(tx, [place.roomTypeId]);
  await assertPlanRoom(tx, member, 'room', numbers.length);

  const saved = await tx
    .insert(rooms)
    .values(numbers.map((number) => ({ ...place, number, orgId: member.orgId })))
    .onConflictDoNothing()
    .returning({ number: rooms.number });

  const created = new Set(saved.map((room) => room.number));
  const taken = numbers.find((number) => !created.has(number));

  if (taken) throw fail('BATCH_TAKEN', 'Room number is already in use', { value: taken });

  return saved.length;
};
