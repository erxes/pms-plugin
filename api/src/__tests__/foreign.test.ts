import {
  type AnyProcedure,
  call,
  isProcedure,
  ORPCError,
  resolveContractProcedures,
} from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { router } from '#/router.ts';
import { addProduct } from '#/test/fake-core.ts';
import { ALL, clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const procedures: [string, AnyProcedure][] = [];

await resolveContractProcedures({ router, path: [] }, ({ contract, path }) => {
  if (isProcedure(contract)) procedures.push([path.join('.'), contract]);
});

/** One organisation's records, from a property to a payment, and what they look like now. */
const theirs = async () => {
  const orgId = newOrg();
  const client = clientAs(orgId);
  const place = await hotel(client, 2);
  const roomId = place.rooms[0]?.id ?? '';

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  const { folio, stay, guests } = await client.reservation.get({ id: reservation.id });

  const charge = await client.folio.addCharge({
    folioId: folio.id,
    kind: 'fee',
    description: 'Late check-out',
    unitPrice: 5000,
  });

  const payment = await client.payment.record({ folioId: folio.id, method: 'cash', amount: 1000 });

  const task = await client.housekeeping.create({
    roomId: place.rooms[1]?.id ?? '',
    type: 'deep_clean',
  });

  const order = await client.maintenance.create({
    propertyId: place.property.id,
    roomId: place.rooms[1]?.id,
    category: 'plumbing',
    description: 'The shower leaks',
  });

  const block = await client.room.block({
    roomId: place.rooms[1]?.id ?? '',
    kind: 'out_of_service',
    reason: 'Painting',
  });

  const massage = await addProduct(orgId, { name: 'Massage', kind: 'service', price: 8000 });

  const line = await client.service.create({
    propertyId: place.property.id,
    productId: massage.id,
  });

  const serviceOrder = await client.serviceOrder.create({
    reservationId: reservation.id,
    serviceId: line.id,
  });

  const ids = {
    propertyId: place.property.id,
    roomTypeId: place.roomType.id,
    roomId,
    ratePlanId: place.plan.id,
    reservationId: reservation.id,
    folioId: folio.id,
    stayId: stay?.id ?? '',
    chargeId: charge.id,
    paymentId: payment.id,
    taskId: task.id,
    orderId: order.id,
    blockId: block.id,
    serviceId: line.id,
    serviceOrderId: serviceOrder.id,
    customerId: guests[0]?.customerId ?? '',
  };

  const state = async () => ({
    reservation: await client.reservation.get({ id: reservation.id }),
    folio: await client.folio.get({ id: folio.id }),
    rooms: await client.room.list({ propertyId: place.property.id }),
    task: await client.housekeeping.get({ id: task.id }),
    order: await client.maintenance.get({ id: order.id }),
    services: await client.service.list({ propertyId: place.property.id }),
    serviceOrder: await client.serviceOrder.get({ id: serviceOrder.id }),
  });

  return { ids, state };
};

const REFUSALS = new Set([400, 402, 403, 404, 409, 422]);

const member = (orgId: string) => ({
  userId: `user-${orgId}`,
  orgId,
  role: 'member' as const,
  permissions: ALL,
  can: () => true,
  tier: 'pro' as const,
  access: 'full' as const,
  canChange: () => true,
  saas: false,
});

/**
 * Another organisation sends every procedure the first one's ids, under every id field and
 * as `id`. Row-level security hides those rows, so each call is refused with a 4xx or
 * answers with nothing of theirs, and their records stay as they were.
 */
describe('another organisation’s ids', async () => {
  const them = await theirs();
  const before = await them.state();
  const values = Object.values(them.ids);

  /** What went wrong when `procedure` got `id`: an error that isn't a 4xx, or their record. */
  const problemOf = async (procedure: AnyProcedure, id: string) => {
    try {
      const answer = await call(
        procedure,
        { ...them.ids, id },
        { context: { member: member(newOrg()) } },
      );

      return JSON.stringify(answer ?? null).includes(id) ? `showed ${id}` : null;
    } catch (error) {
      const status = error instanceof ORPCError ? error.status : 500;

      return REFUSALS.has(status) ? null : `${status} for ${id}: ${String(error)}`;
    }
  };

  it.each(procedures)('%s refuses them or shows nothing of theirs', async (_path, procedure) => {
    const problems: (string | null)[] = [];

    for (const id of values) problems.push(await problemOf(procedure, id));

    expect(problems.filter(Boolean)).toEqual([]);
  });

  it('leaves their records as they were', async () => {
    await expect(them.state()).resolves.toEqual(before);
  });
});
