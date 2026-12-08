import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vite-plus/test';
import { setup } from '#/test/folio.ts';
import { ALL, clientAs, newOrg } from '#/test/helpers.ts';

describe('cash added and removed by hand', () => {
  it('replays a request only for its own cashier and movement, including after acceptance', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const other = clientAs(org, ALL, 'cashier-2');

    const addProperty = (code: string) =>
      client.property.create({ code, name: code, currency: 'MNT', timezone: 'UTC' });

    const { id: propertyId } = await addProperty('EAST');
    const open = { amount: 20, requestId: randomUUID() };
    const { id: shiftId } = await client.drawer.open({ propertyId, ...open });

    const move = {
      propertyId,
      shiftId,
      requestId: randomUUID(),
      kind: 'add' as const,
      amount: 80,
      reason: 'Change for reception',
    };

    await expect(client.drawer.move({ ...move, amount: 0 })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await expect(client.drawer.move({ ...move, reason: '  ' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
    });
    await Promise.all([client.drawer.move(move), client.drawer.move(move)]);
    await expect(other.drawer.move(move)).rejects.toMatchObject({ code: 'TAKEN' });
    await expect(client.drawer.move({ ...move, amount: 70 })).rejects.toMatchObject({
      code: 'TAKEN',
    });
    await client.drawer.submit({ propertyId, shiftId, amount: 100, revision: 1 });

    const remove = {
      ...move,
      kind: 'remove' as const,
      requestId: randomUUID(),
      amount: 30,
      reason: 'Safe deposit',
    };

    await other.drawer.move(remove);
    const pending = await client.drawer.current({ propertyId });
    expect(pending.movements).toMatchObject([
      {
        kind: 'remove',
        amount: -30,
        actorId: 'cashier-2',
        reason: 'Safe deposit',
        phase: 'handover',
      },
    ]);
    const next = await other.drawer.accept({ propertyId, shiftId, revision: 3, amount: 70 });

    await client.drawer.move(move);
    await other.drawer.move(remove);
    await expect(client.drawer.move({ ...move, requestId: randomUUID() })).rejects.toMatchObject({
      code: 'DRAWER_STATE',
    });
    await expect(client.drawer.move({ ...move, shiftId: next.id })).rejects.toMatchObject({
      code: 'TAKEN',
    });
    expect((await client.drawer.current({ propertyId })).shift).toMatchObject({
      id: next.id,
      openingCash: 70,
      balance: 70,
      revision: 0,
    });

    const west = await addProperty('WEST');
    const westShift = await client.drawer.open({ ...open, propertyId: west.id });
    await client.drawer.move({ ...move, propertyId: west.id, shiftId: westShift.id });
    expect((await client.drawer.current({ propertyId: west.id })).shift).toMatchObject({
      balance: 100,
      revision: 1,
    });
  });

  it('preserves a property and its currency once it holds even a single signed opening', async () => {
    const client = clientAs(newOrg());

    const { id } = await client.property.create({
      code: 'FIRST',
      name: 'First',
      currency: 'MNT',
      timezone: 'UTC',
    });

    await client.drawer.open({ propertyId: id, amount: 10, requestId: randomUUID() });

    await expect(client.property.update({ id, currency: 'USD' })).rejects.toMatchObject({
      code: 'CURRENCY_IN_USE',
    });
    await expect(client.property.remove({ id })).rejects.toMatchObject({
      code: 'PROPERTY_HAS_HISTORY',
    });
    await expect(client.property.removeImported({ id, preview: true })).rejects.toMatchObject({
      code: 'PROPERTY_NOT_IMPORTED',
    });
    await expect(client.property.removeImported({ id })).rejects.toMatchObject({
      code: 'PROPERTY_NOT_IMPORTED',
    });
    expect((await client.drawer.current({ propertyId: id })).shift).toMatchObject({
      openingCash: 10,
    });
  });

  it('rolls back the payment and its movement together if the balance cannot be represented exactly', async () => {
    const { client, place, folio } = await setup();
    const propertyId = place.property.id;
    await client.drawer.open({
      propertyId,
      amount: Number.MAX_SAFE_INTEGER,
      requestId: randomUUID(),
    });

    await expect(
      client.payment.record({ folioId: folio.id, method: 'cash', amount: 1 }),
    ).rejects.toMatchObject({ code: 'AMOUNT_TOO_LARGE' });
    expect((await client.folio.get({ id: folio.id })).payments).toEqual([]);
    expect((await client.drawer.current({ propertyId })).shift).toMatchObject({
      balance: Number.MAX_SAFE_INTEGER,
      revision: 0,
    });
  });
});
