import { randomUUID } from 'node:crypto';
import { expect, it } from 'vite-plus/test';
import { inOrder } from '#/lib/sequence.ts';
import { addMember } from '#/test/fake-team.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

it('shows only participating staff names and pages cash movements for the permitted shifts', async () => {
  const org = newOrg();
  const owner = clientAs(org);
  const { property } = await hotel(owner);
  const propertyId = property.id;
  const staff = clientAs(org, ['pms.drawer.work'], 'desk');
  const next = clientAs(org, ['pms.drawer.work'], 'next');
  addMember(org, 'desk', 'member', true, [], 'Morning receptionist');
  addMember(org, 'other', 'member', true, [], 'Other staff');

  const { id: shiftId } = await staff.drawer.open({
    propertyId,
    requestId: randomUUID(),
    amount: 0,
  });

  const target = { propertyId, shiftId };
  await staff.drawer.move({
    ...target,
    requestId: randomUUID(),
    kind: 'add',
    amount: 100,
    reason: 'Change',
  });
  await staff.drawer.move({
    ...target,
    requestId: randomUUID(),
    kind: 'remove',
    amount: 10,
    reason: 'Safe',
  });
  const log = await staff.drawer.movements({ ...target, limit: 1 });
  expect(log.items).toMatchObject([{ amount: -10, actorId: 'desk', reason: 'Safe' }]);
  expect(log.members).toEqual([{ id: 'desk', name: 'Morning receptionist' }]);
  expect(log.nextCursor).toBeTruthy();
  expect(
    await staff.drawer.movements({ ...target, limit: 1, cursor: log.nextCursor ?? '' }),
  ).toMatchObject({
    items: [{ amount: 100, reason: 'Change' }],
    nextCursor: null,
  });

  const state = await staff.drawer.current({ propertyId });
  expect(state.members).toEqual(log.members);
  await staff.drawer.submit({ ...target, revision: state.shift?.revision ?? -1, amount: 90 });
  const waiting = await next.drawer.current({ propertyId });

  const second = await next.drawer.accept({
    ...target,
    revision: waiting.shift?.revision ?? -1,
    amount: 90,
  });

  expect((await next.drawer.movements(target)).items).toHaveLength(2);

  const secondTarget = { propertyId, shiftId: second.id, amount: 90 };
  const active = await next.drawer.current({ propertyId });
  await next.drawer.submit({ ...secondTarget, revision: active.shift?.revision ?? -1 });
  const returned = await staff.drawer.current({ propertyId });
  await staff.drawer.accept({ ...secondTarget, revision: returned.shift?.revision ?? -1 });
  await expect(staff.drawer.movements(target)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  expect((await owner.drawer.movements(target)).items).toHaveLength(2);
});

it('keeps the latest 20 handover movements in the preview and the complete history in the ledger', async () => {
  const desk = clientAs(newOrg());
  const { property } = await hotel(desk);
  const propertyId = property.id;

  const { id: shiftId } = await desk.drawer.open({
    propertyId,
    requestId: randomUUID(),
    amount: 0,
  });

  const target = { propertyId, shiftId };
  await desk.drawer.submit({ ...target, revision: 0, amount: 0 });
  await inOrder(
    Array.from({ length: 21 }, (_, index) => index + 1),
    async (amount) => {
      await desk.drawer.move({
        ...target,
        requestId: randomUUID(),
        kind: 'add',
        amount,
        reason: 'Change added before acceptance',
      });
    },
  );
  const pending = await desk.drawer.current({ propertyId });
  const history = await desk.drawer.movements({ ...target, limit: 21 });
  expect(history.items).toHaveLength(21);
  expect(pending.moreMovements).toBe(true);
  expect(pending.movements).toEqual(history.items.slice(0, 20).toReversed());
  expect(pending.shift?.balance).toBe(231);
});
