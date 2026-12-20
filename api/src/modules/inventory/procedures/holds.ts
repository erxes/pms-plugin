import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, getTableColumns, sql } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { lockKey, type Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/outbox.ts';
import { holds } from '#/db/schema/reservations.ts';
import { reads, writes } from '#/orpc.ts';
import { inProperty, ofRecord, Within } from '#/modules/access/scope.ts';
import { openProperty, rulesFor } from '#/modules/properties/procedures/properties.ts';
import { assertDates } from '#/modules/reservations/models/model.ts';
import { Day, Id, IdempotencyKey, Short } from '#/lib/validation.ts';
import { assertAvailable, lockRoomType } from '../availability.ts';
import { fail, found } from '#/lib/errors.ts';
import { summary } from '#/manifest/summaries.ts';

const { orgId, idempotencyKey, ...fields } = getTableColumns(holds);

/**
 * `live` is told by the database's clock, the one availability counts holds with, so a hold is
 * never shown live after it stopped keeping its room.
 */
const columns = {
  ...fields,
  live: sql<boolean>`${holds.status} = 'active' and ${holds.expiresAt} > now()`,
};

const Hold = createSelectSchema(holds)
  .omit({ orgId: true, idempotencyKey: true })
  .extend({ live: z.boolean() });

export type HoldRow = z.infer<typeof Hold>;

export const loadHold = async (tx: Tx, id: string) =>
  found((await tx.select(columns).from(holds).where(eq(holds.id, id)))[0], 'hold');

const HoldRequest = z.object({
  propertyId: Id,
  roomTypeId: Id,
  checkIn: Day,
  checkOut: Day,
  minutes: z
    .int()
    .min(1)
    .max(60 * 24 * 14)
    .optional(),
  externalReference: Short.nullable().default(null),
  idempotencyKey: IdempotencyKey.optional(),
});

const payloadOf = (hold: HoldRow) => ({
  holdId: hold.id,
  propertyId: hold.propertyId,
  roomTypeId: hold.roomTypeId,
  checkIn: hold.checkIn,
  checkOut: hold.checkOut,
  expiresAt: hold.expiresAt.toISOString(),
  externalReference: hold.externalReference,
});

export const placeHold = async (
  tx: Tx,
  member: PluginMember,
  request: z.input<typeof HoldRequest>,
) => {
  if (request.idempotencyKey) await lockKey(tx, member.orgId, request.idempotencyKey);

  const property = await openProperty(tx, request.propertyId);
  const roomType = await lockRoomType(tx, request.roomTypeId);

  if (request.idempotencyKey) {
    const [same] = await tx
      .select(columns)
      .from(holds)
      .where(eq(holds.idempotencyKey, request.idempotencyKey));

    // The key is the organisation's; a hold it names in another property is not this caller's.
    if (same && same.propertyId !== property.id) {
      throw fail('TAKEN', 'That idempotencyKey was used for another hold', {
        field: 'idempotencyKey',
      });
    }

    if (same) return same;
  }

  if (roomType.propertyId !== property.id)
    throw fail('WRONG_PROPERTY', 'That room type is in another property', { field: 'roomTypeId' });

  const rules = await rulesFor(tx, property);

  assertDates(request, rules.today);
  await assertAvailable(tx, { ...request, roomType });

  const [saved] = await tx
    .insert(holds)
    .values({
      ...request,
      orgId: member.orgId,
      expiresAt: sql`now() + make_interval(mins => ${request.minutes ?? rules.holdMinutes})`,
      createdBy: member.userId,
    })
    .returning(columns);

  const hold = found(saved, 'hold');

  await publishEvent(tx, {
    orgId: member.orgId,
    propertyId: hold.propertyId,
    type: 'pms.inventory_hold.created',
    entityType: 'hold',
    entityId: hold.id,
    payload: payloadOf(hold),
    summary: summary('Held a {{roomType}} room, {{checkIn}} to {{checkOut}}', {
      roomType: roomType.name,
      checkIn: hold.checkIn,
      checkOut: hold.checkOut,
    }),
    actorUserId: member.userId,
  });

  return hold;
};

export const releaseHold = async (tx: Tx, member: PluginMember, id: string) => {
  const [released] = await tx
    .update(holds)
    .set({ status: 'released' })
    .where(and(eq(holds.id, id), eq(holds.status, 'active')))
    .returning(columns);

  if (released) {
    await publishEvent(tx, {
      orgId: member.orgId,
      propertyId: released.propertyId,
      type: 'pms.inventory_hold.released',
      entityType: 'hold',
      entityId: released.id,
      payload: payloadOf(released),
      summary: summary('Released the held room, {{checkIn}} to {{checkOut}}', {
        checkIn: released.checkIn,
        checkOut: released.checkOut,
      }),
      actorUserId: member.userId,
    });
  }

  return released ?? loadHold(tx, id);
};

export interface HoldUse {
  propertyId: string;
  roomTypeId: string;
  checkIn: string;
  checkOut: string;
}

export const holdToUse = async (tx: Tx, id: string, use: HoldUse) => {
  const hold = await loadHold(tx, id);

  const matches =
    hold.propertyId === use.propertyId &&
    hold.roomTypeId === use.roomTypeId &&
    hold.checkIn === use.checkIn &&
    hold.checkOut === use.checkOut;

  if (!hold.live || !matches) {
    throw fail('HOLD_GONE', 'That hold has expired, was released or is for another room or dates');
  }

  return hold;
};

export const convertHold = async (
  tx: Tx,
  member: PluginMember,
  conversion: { hold: HoldRow; reservationId: string; number: string },
) => {
  const { hold, reservationId, number } = conversion;

  await tx.update(holds).set({ status: 'confirmed', reservationId }).where(eq(holds.id, hold.id));
  await publishEvent(tx, {
    orgId: member.orgId,
    propertyId: hold.propertyId,
    type: 'pms.inventory_hold.confirmed',
    entityType: 'hold',
    entityId: hold.id,
    payload: { ...payloadOf(hold), reservationId },
    summary: summary('The held room became reservation {{number}}', { number }),
    actorUserId: member.userId,
  });
};

const create = writes(PERMISSIONS.reservationManage)
  .use(inProperty())
  .route({
    summary:
      'Hold one room of a room type for YYYY-MM-DD dates for some minutes so it cannot be sold meanwhile',
  })
  .input(HoldRequest)
  .output(Hold)
  .handler(async ({ input, context: { tx, member } }) => placeHold(tx, member, input));

const get = reads(PERMISSIONS.reservationView)
  .use(ofRecord('hold'))
  .route({ summary: 'Get one inventory hold, with whether it still keeps its room' })
  .input(Within.extend({ id: Id }))
  .output(Hold)
  .handler(async ({ input, context: { tx } }) => loadHold(tx, input.id));

const release = writes(PERMISSIONS.reservationManage)
  .use(ofRecord('hold'))
  .route({ summary: 'Release an inventory hold so its room is for sale again' })
  .input(Within.extend({ id: Id }))
  .output(Hold)
  .handler(async ({ input, context: { tx, member } }) => {
    const hold = await loadHold(tx, input.id);

    if (hold.status === 'confirmed') {
      throw fail('WRONG_STATUS', 'This hold became a reservation: cancel the reservation', {
        status: hold.status,
      });
    }

    return releaseHold(tx, member, hold.id);
  });

export const holdProcedures = { create, get, release };
