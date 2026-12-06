import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { folios } from '#/db/schema/folios.ts';
import { groups } from '#/db/schema/groups.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { fail, found } from '#/lib/errors.ts';
import { Id, Money } from '#/lib/validation.ts';
import { openFolio } from '#/modules/folios/models/model.ts';
import { type Totals, totalOf } from '#/modules/folios/services/balances.ts';
import { masterFolioOf } from '#/modules/folios/services/groups.ts';
import { type ReservationRow, selectListed } from '../models/model.ts';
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
  required: Money.min(1).nullable(),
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

/** The statuses of a room the group still has booked or staying. */
const LIVE: readonly ReservationRow['status'][] = ['pending', 'confirmed', 'checked_in'];

type Member = Pick<
  ReservationRow,
  'id' | 'number' | 'status' | 'currency' | 'price' | 'totalAmount' | 'depositAmount'
> & { roomTypeName: string };

type Master = { id: string; currency: string; totals: Totals } | null;

/** The group's rooms, lowest number first. */
export const groupRoomsOf = (tx: Tx, group: Group) =>
  selectListed(tx).where(inGroup(group)).orderBy(asc(reservations.number), asc(reservations.id));

export const groupMasterOf = async (tx: Tx, group: Group) => {
  const [master] = await tx
    .select({
      id: folios.id,
      number: folios.number,
      currency: folios.currency,
      status: folios.status,
    })
    .from(folios)
    .where(and(eq(folios.propertyId, group.propertyId), eq(folios.groupId, group.groupId)));

  return master ? { ...master, totals: await totalOf(tx, master.id) } : null;
};

const requirementOf = async (tx: Tx, group: Group) => {
  const [row] = await tx
    .select({ depositRequired: groups.depositRequired })
    .from(groups)
    .where(and(eq(groups.propertyId, group.propertyId), eq(groups.groupId, group.groupId)));

  return row?.depositRequired ?? null;
};

/** The figures from rooms and a master folio the caller already loaded. */
export const depositFrom = async (
  tx: Tx,
  group: Group,
  members: Member[],
  master: Master,
): Promise<GroupDeposit> => {
  const first = found(members[0], 'reservation');

  const shares = members
    .filter(({ status }) => status !== 'cancelled' && status !== 'no_show')
    .map((member) => ({
      reservationId: member.id,
      number: member.number,
      roomTypeName: member.roomTypeName,
      ratePlanName: member.price.ratePlanName,
      total: member.totalAmount,
      deposit: member.depositAmount,
    }));

  const required = await requirementOf(tx, group);
  const received = master ? master.totals.paid - master.totals.refunded : 0;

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

export const groupDepositOf = async (tx: Tx, group: Group) =>
  depositFrom(tx, group, await groupRoomsOf(tx, group), await groupMasterOf(tx, group));

const byNumber = (a: { number: string }, b: { number: string }) =>
  a.number.localeCompare(b.number, undefined, { numeric: true });

/** Set or clear the group's deposit requirement; a requirement needs the master folio. */
export const setDeposit = async (
  tx: Tx,
  member: PluginMember,
  group: Group,
  required: number | null,
) => {
  const members = (await lockGroup(tx, group)).toSorted(byNumber);
  const first = found(members[0], 'reservation');

  if (required !== null && !members.some(({ status }) => LIVE.includes(status)))
    throw fail('WRONG_STATUS', 'A deposit needs a group with rooms still booked', {
      status: first.status,
    });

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
