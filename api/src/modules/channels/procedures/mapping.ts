import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import { PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { recordAudit } from '#/db/outbox.ts';
import { channelConnections, channelRateMaps, channelRoomMaps } from '#/db/schema/channels.ts';
import { roomTypes } from '#/db/schema/property.ts';
import { ratePlans } from '#/db/schema/rates.ts';
import { fail } from '#/lib/errors.ts';
import { Id, Short } from '#/lib/validation.ts';
import { ofRecord, Within } from '#/modules/access/scope.ts';
import { readsCore, writes } from '#/orpc.ts';
import { ADAPTERS } from '../adapters.ts';
import { accountOf, asked } from '../services/accounts.ts';
import { forgetAri } from '../services/ari.ts';
import { connectionAt, detailOf, loadConnection } from '../services/connections.ts';
import { queuePush } from '../services/hook.ts';
import { ConnectionDetail, RemoteProducts } from '../types/channels.ts';

const products = readsCore(PERMISSIONS.channelView)
  .use(ofRecord('connection'))
  .route({
    summary: 'The room types and rate plans the channel manager has for a connected property',
  })
  .input(Within.extend({ id: Id }))
  .output(RemoteProducts)
  .handler(async ({ input, context: { member } }) => {
    const found = await withOrg(member.orgId, async (tx) => {
      await loadConnection(tx, input.id);

      return connectionAt(tx, input.id);
    });

    if (!found) return { roomTypes: [], ratePlans: [] };

    const key = await accountOf(member.orgId, found.account);

    return asked(ADAPTERS[found.account.adapter].products(key, found.connection.externalId));
  });

const RoomMapInput = z.object({
  roomTypeId: Id,
  externalId: Id,
  externalName: Short.default(''),
  /** Rooms kept back from the channel on every night. */
  holdBack: z.int().min(0).max(1000).default(0),
});

const RateMapInput = z.object({
  roomTypeId: Id,
  ratePlanId: Id,
  externalId: Id,
  externalName: Short.default(''),
  /** Added to the PMS price on the channel: 15 sells a 100 night at 115. */
  markupPercent: z.number().gt(-100).max(300).default(0),
});

const once = (values: string[]) => new Set(values).size === values.length;

const Mapping = Within.extend({
  id: Id,
  roomMaps: z.array(RoomMapInput).max(200),
  rateMaps: z.array(RateMapInput).max(1000),
})
  .refine(({ roomMaps }) => once(roomMaps.map((map) => map.roomTypeId)), {
    message: 'Map each room type once',
    path: ['roomMaps'],
  })
  .refine(
    ({ roomMaps, rateMaps }) =>
      once([...roomMaps, ...rateMaps].map((map) => map.externalId)) &&
      once(rateMaps.map((map) => `${map.roomTypeId}:${map.ratePlanId}`)),
    { message: 'Map each channel room type and rate plan once', path: ['rateMaps'] },
  );

/** Every mapped room type and plan is the connection's property's, and each plan's room type is mapped. */
const assertOwn = async (tx: Tx, propertyId: string, input: z.infer<typeof Mapping>) => {
  const typeIds = [...new Set([...input.roomMaps, ...input.rateMaps].map((map) => map.roomTypeId))];
  const planIds = [...new Set(input.rateMaps.map((map) => map.ratePlanId))];

  const types = typeIds.length
    ? await tx
        .select({ id: roomTypes.id })
        .from(roomTypes)
        .where(and(inArray(roomTypes.id, typeIds), eq(roomTypes.propertyId, propertyId)))
    : [];

  if (types.length !== typeIds.length) {
    throw fail('WRONG_PROPERTY', 'A room type is not this property’s', { field: 'roomTypeId' });
  }

  const plans = planIds.length
    ? await tx
        .select({ id: ratePlans.id })
        .from(ratePlans)
        .where(and(inArray(ratePlans.id, planIds), eq(ratePlans.propertyId, propertyId)))
    : [];

  if (plans.length !== planIds.length) {
    throw fail('WRONG_PROPERTY', 'A rate plan is not this property’s', { field: 'ratePlanId' });
  }

  const mapped = new Set(input.roomMaps.map((map) => map.roomTypeId));

  if (input.rateMaps.some((map) => !mapped.has(map.roomTypeId))) {
    throw fail('NOT_MAPPED', 'Map the room type before its rate plans');
  }
};

const map = writes(PERMISSIONS.channelManage)
  .use(ofRecord('connection'))
  .route({
    summary:
      'Sets which room types and rate plans a connection sells, with rooms held back and a markup. A selling connection sends every night again',
  })
  .input(Mapping)
  .output(ConnectionDetail)
  .handler(async ({ input, context: { tx, member } }) => {
    const { orgId, userId } = member;
    const connection = await loadConnection(tx, input.id, 'update');

    await assertOwn(tx, connection.propertyId, input);

    await tx.delete(channelRateMaps).where(eq(channelRateMaps.connectionId, connection.id));
    await tx.delete(channelRoomMaps).where(eq(channelRoomMaps.connectionId, connection.id));

    if (input.roomMaps.length) {
      await tx
        .insert(channelRoomMaps)
        .values(input.roomMaps.map((one) => ({ ...one, orgId, connectionId: connection.id })));
    }

    if (input.rateMaps.length) {
      await tx
        .insert(channelRateMaps)
        .values(input.rateMaps.map((one) => ({ ...one, orgId, connectionId: connection.id })));
    }

    await forgetAri(tx, connection.id);
    await tx
      .update(channelConnections)
      .set({ fullSyncAt: null })
      .where(eq(channelConnections.id, connection.id));

    if (connection.status !== 'mapping') await queuePush(tx, orgId, connection.id);

    const detail = await detailOf(tx, connection.id);

    await recordAudit(tx, {
      orgId,
      userId,
      action: 'pms.channel.mapped',
      targetType: 'channel',
      targetId: connection.id,
      targetLabel: detail.propertyName,
      changes: { roomMaps: input.roomMaps.length, rateMaps: input.rateMaps.length },
    });

    return detail;
  });

export const mappingProcedures = { products, map };
