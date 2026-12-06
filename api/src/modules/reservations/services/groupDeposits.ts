import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { folios } from '#/db/schema/folios.ts';
import { groups } from '#/db/schema/groups.ts';
import { roomTypes } from '#/db/schema/property.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { found } from '#/lib/errors.ts';
import { Id, Money } from '#/lib/validation.ts';
import { openFolio } from '#/modules/folios/models/model.ts';
import { totalOf } from '#/modules/folios/services/balances.ts';
import { masterFolioOf } from '#/modules/folios/services/groups.ts';
import { type GroupRef, inGroup, lockGroup } from './groups.ts';

type Group = z.infer<typeof GroupRef>;

const DepositShare = z.object({
  reservationId: Id,
  number: z.string(),
  roomTypeName: z.string(),
  ratePlanName: z.string(),
  total: z.int(),
  deposit: z.int(),
});

export const GroupDeposit = z.object({
  /** What staff asked the group to pay; null when the group needs no deposit. */
  required: Money.nullable(),
  /** The members' rate-plan deposits, rooms cancelled or not arrived left out. */
  calculated: z.int(),
  /** Paid minus refunded on the group's master folio, never on the room folios. */
  received: z.int(),
  remaining: z.int(),
  currency: z.string(),
  folioId: Id.nullable(),
  shares: z.array(DepositShare),
});

export type GroupDeposit = z.infer<typeof GroupDeposit>;

const requirementOf = async (tx: Tx, group: Group) => {
  const [row] = await tx
    .select({ depositRequired: groups.depositRequired })
    .from(groups)
    .where(and(eq(groups.propertyId, group.propertyId), eq(groups.groupId, group.groupId)));

  return row?.depositRequired ?? null;
};

export const groupDepositOf = async (tx: Tx, group: Group): Promise<GroupDeposit> => {
  const members = await tx
    .select({
      reservationId: reservations.id,
      number: reservations.number,
      status: reservations.status,
      currency: reservations.currency,
      price: reservations.price,
      roomTypeName: roomTypes.name,
      total: reservations.totalAmount,
      deposit: reservations.depositAmount,
    })
    .from(reservations)
    .innerJoin(roomTypes, eq(roomTypes.id, reservations.roomTypeId))
    .where(inGroup(group))
    .orderBy(asc(reservations.number), asc(reservations.id));

  const first = found(members[0], 'reservation');

  const [master] = await tx
    .select({ id: folios.id, currency: folios.currency })
    .from(folios)
    .where(and(eq(folios.propertyId, group.propertyId), eq(folios.groupId, group.groupId)));

  const shares = members
    .filter(({ status }) => status !== 'cancelled' && status !== 'no_show')
    .map(({ reservationId, number, roomTypeName, price, total, deposit }) => ({
      reservationId,
      number,
      roomTypeName,
      ratePlanName: price.ratePlanName,
      total,
      deposit,
    }));

  const required = await requirementOf(tx, group);
  const totals = master ? await totalOf(tx, master.id) : null;
  const received = totals ? totals.paid - totals.refunded : 0;

  return {
    required,
    calculated: shares.reduce((sum, share) => sum + share.deposit, 0),
    received,
    remaining: required === null ? 0 : Math.max(required - received, 0),
    currency: master?.currency ?? first.currency,
    folioId: master?.id ?? null,
    shares,
  };
};

/** Set or clear the group's deposit requirement; a requirement needs the master folio. */
export const setDeposit = async (
  tx: Tx,
  member: PluginMember,
  group: Group,
  required: number | null,
) => {
  const members = await lockGroup(tx, group);

  const first = found(
    members.toSorted((a, b) => a.number.localeCompare(b.number))[0],
    'reservation',
  );

  const before = await requirementOf(tx, group);

  await tx
    .insert(groups)
    .values({ ...group, orgId: member.orgId, depositRequired: required, updatedBy: member.userId })
    .onConflictDoUpdate({
      target: [groups.orgId, groups.propertyId, groups.groupId],
      set: { depositRequired: required, updatedBy: member.userId, updatedAt: new Date() },
    });

  if (required !== null && !(await masterFolioOf(tx, group)))
    await openFolio(tx, member, { ...group, currency: first.currency }, null, group.groupId);

  if (before === required) return;

  await recordAudit(tx, {
    orgId: member.orgId,
    userId: member.userId,
    action: 'pms.group.deposit_changed',
    targetType: 'reservation',
    targetId: first.id,
    targetLabel: first.groupName,
    changes: { depositRequired: { from: before, to: required } },
  });
};
