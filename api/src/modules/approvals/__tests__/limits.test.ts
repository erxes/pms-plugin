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
