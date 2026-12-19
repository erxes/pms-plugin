import { expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { ALL, clientAs, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

it('gates initial discounts and retains the rest of a requested stay change', async () => {
  const org = newOrg();
  const desk = clientAs(org, ALL, 'desk');
  const manager = clientAs(org, ALL, 'manager');
  const place = await hotel(desk);
  const propertyId = place.property.id;
  await desk.settings.update({ propertyId, approvalLimit: NIGHT / 2 });
  const input = stayOf(place, 3, 6);
  await expect(
    desk.reservation.create({ ...input, discount: NIGHT, confirm: true }),
  ).rejects.toMatchObject({ code: 'APPROVAL_REQUIRED' });
  const reservation = await desk.reservation.create({ ...input, confirm: true });

  const request = {
    requestId: crypto.randomUUID(),
    propertyId,
    reason: 'Change dates and price',
    action: {
      type: 'reservation.discount' as const,
      reservationId: reservation.id,
      discount: NIGHT,
      stay: { adults: 2 },
    },
  };

  const viewer = clientAs(
    org,
    ALL.filter((p) => p !== PERMISSIONS.reservationManage),
    'viewer',
  );

  await expect(viewer.approval.request(request)).rejects.toMatchObject({
    code: 'NOT_ALLOWED',
    data: { permission: PERMISSIONS.reservationManage },
  });
  const asked = await desk.approval.request(request);
  await manager.approval.approve({ id: asked.id });
  await expect(desk.reservation.get({ id: reservation.id })).resolves.toMatchObject({
    adults: 2,
    price: { discount: NIGHT },
  });
});

it('checks the tax-inclusive reduction and refuses a changed or invalid percentage', async () => {
  const org = newOrg();
  const desk = clientAs(org, ALL, 'desk');
  const manager = clientAs(org, ALL, 'manager');

  const {
    property: { id: propertyId },
  } = await hotel(desk);

  await desk.settings.update({
    propertyId,
    taxPercent: 10,
    taxIncluded: false,
    approvalLimit: 10000,
  });
  const outlet = await desk.outlet.create({ propertyId, name: 'Cafe' });
  const item = await desk.outlet.addItem({ outletId: outlet.id, name: 'Soup', price: 100000 });
  const { id } = await desk.check.open({ outletId: outlet.id });
  await desk.check.addLine({ checkId: id, itemId: item.id });
  await expect(desk.check.discount({ id, kind: 'percent', value: 10 })).rejects.toMatchObject({
    code: 'APPROVAL_REQUIRED',
    data: { amount: 11000 },
  });

  const ask = (value: number) =>
    desk.approval.request({
      requestId: crypto.randomUUID(),
      propertyId,
      reason: 'Late order',
      action: { type: 'check.discount', checkId: id, kind: 'percent', value },
    });

  await expect(ask(101)).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  const approved = await ask(10);
  expect(approved.amount).toBe(11000);
  await desk.check.addLine({ checkId: id, itemId: item.id });
  await expect(manager.approval.approve({ id: approved.id })).rejects.toMatchObject({
    code: 'WRONG_STATUS',
  });
  expect((await desk.check.get({ id })).discount).toBe(0);
});

it('blocks a stale reservation discount even when its amount has not changed', async () => {
  const org = newOrg();
  const client = clientAs(org, ALL, 'desk');
  const place = await hotel(client);
  const { id } = await client.reservation.create({ ...stayOf(place, 3, 6), confirm: true });

  const request = await client.approval.request({
    requestId: crypto.randomUUID(),
    propertyId: place.property.id,
    reason: 'Change party',
    action: {
      type: 'reservation.discount',
      reservationId: id,
      discount: NIGHT,
      stay: { adults: 2 },
    },
  });

  await client.reservation.modify({ id, adults: 2 });
  await expect(
    clientAs(org, ALL, 'manager').approval.approve({ id: request.id }),
  ).rejects.toMatchObject({ code: 'WRONG_STATUS', data: { status: 'changed' } });
  expect((await client.reservation.get({ id })).price.discount).toBe(0);
});

it.each(['percent', 'amount'] as const)(
  'requires approval for a growing %s discount before billing',
  async (kind) => {
    const org = newOrg();
    const client = clientAs(org, ALL, 'desk');

    const {
      property: { id: propertyId },
    } = await hotel(client);

    await client.settings.update({ propertyId, approvalLimit: 10000 });
    const outlet = await client.outlet.create({ propertyId, name: 'Cafe' });
    const item = await client.outlet.addItem({ outletId: outlet.id, name: 'Soup', price: 20000 });
    const { id } = await client.check.open({ outletId: outlet.id });
    const value = kind === 'percent' ? 100 : 20000;
    await client.check.discount({ id, kind, value });
    await client.check.addLine({ checkId: id, itemId: item.id });
    await expect(client.check.bill({ id })).rejects.toMatchObject({
      code: 'APPROVAL_REQUIRED',
      data: { amount: 20000 },
    });

    const request = await client.approval.request({
      requestId: crypto.randomUUID(),
      propertyId,
      reason: 'Comp',
      action: { type: 'check.discount', checkId: id, kind, value },
    });

    await clientAs(org, ALL, 'manager').approval.approve({ id: request.id });
    await expect(client.check.bill({ id })).resolves.toMatchObject({ discount: 20000 });
  },
);

it('requires clearing a positive approval limit before switching currency', async () => {
  const client = clientAs(newOrg());

  const { id } = await client.property.create({
    code: 'NEW',
    name: 'New',
    timezone: 'UTC',
    currency: 'MNT',
  });

  await client.settings.update({ propertyId: id, approvalLimit: 1000 });
  await expect(client.property.update({ id, currency: 'USD' })).rejects.toMatchObject({
    code: 'CURRENCY_IN_USE',
  });
  await client.settings.update({ propertyId: id, approvalLimit: 0 });
  await expect(client.property.update({ id, currency: 'USD' })).resolves.toMatchObject({
    currency: 'USD',
  });
});
