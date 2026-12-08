import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { clientAs, newOrg, type Client } from '#/test/helpers.ts';

const drawerAt = async (client: Client, propertyId: string) => {
  const state = await client.drawer.current({ propertyId });

  if (!state.shift) throw new Error('Expected an open drawer');

  return { ...state, shift: state.shift };
};

describe('the signatures on the reception drawer', () => {
  it('lets a custom supervisor count for a holder and grants acceptance to a different working member', async () => {
    const org = newOrg();

    const { id: propertyId } = await clientAs(org).property.create({
      code: 'INN',
      name: 'Inn',
      timezone: 'UTC',
      currency: 'MNT',
    });

    const desk = clientAs(org, [PERMISSIONS.drawerWork], 'desk');
    const supervisor = clientAs(org, [PERMISSIONS.drawerSupervise], 'lead', 'shift_lead');
    const opening = { propertyId, amount: 80, requestId: randomUUID() };
    const { id: shiftId } = await desk.drawer.open(opening);

    expect(await drawerAt(desk, propertyId)).toMatchObject({
      previous: null,
      canSubmit: true,
      canOverride: false,
      canAccept: false,
    });
    const before = await drawerAt(supervisor, propertyId);
    expect(before).toMatchObject({ canSubmit: true, canOverride: true, canAccept: false });
    expect(before.shift).not.toHaveProperty('orgId');
    expect(before.shift).not.toHaveProperty('requestId');

    const count = {
      propertyId,
      shiftId,
      revision: before.shift.revision,
      amount: 80,
      overrideReason: 'Holder left sick',
      note: 'Room 110 arrives after midnight',
    };

    await supervisor.drawer.submit(count);
    expect(await drawerAt(supervisor, propertyId)).toMatchObject({
      canSubmit: false,
      canOverride: false,
      canAccept: false,
    });
    const pending = await drawerAt(desk, propertyId);
    expect(pending).toMatchObject({ canSubmit: false, canOverride: false, canAccept: true });
    const accept = { propertyId, shiftId, revision: pending.shift.revision, amount: 80 };
    await expect(supervisor.drawer.accept(accept)).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await desk.drawer.accept(accept);
    const received = await drawerAt(desk, propertyId);
    expect(received).toMatchObject({
      shift: { holderId: 'desk', previousShiftId: shiftId },
      previous: {
        id: shiftId,
        holderId: 'desk',
        submittedBy: 'lead',
        acceptedBy: 'desk',
        countedCash: 80,
        acceptedCash: 80,
        note: count.note,
        overrideReason: count.overrideReason,
      },
    });
    expect(received.previous?.submittedAt).toBeInstanceOf(Date);
    expect(received.previous?.acceptedAt).toEqual(received.shift.openedAt);
  });

  it('returns the original shift only for an exact retry by the original signer, even after another transfer', async () => {
    const org = newOrg();

    const { id: propertyId } = await clientAs(org).property.create({
      code: 'INN',
      name: 'Inn',
      timezone: 'UTC',
      currency: 'MNT',
    });

    const morning = clientAs(org, [PERMISSIONS.drawerWork], 'morning');
    const evening = clientAs(org, [PERMISSIONS.drawerWork], 'evening');
    const opening = { propertyId, amount: 80, requestId: randomUUID() };
    const first = await morning.drawer.open(opening);

    const count = {
      propertyId,
      shiftId: first.id,
      revision: (await drawerAt(morning, propertyId)).shift.revision,
      amount: 80,
    };

    const signed = { ...count, note: 'Late arrival' };
    await morning.drawer.submit(signed);
    const acceptance = { ...count, revision: (await drawerAt(evening, propertyId)).shift.revision };
    const second = await evening.drawer.accept(acceptance);

    const nextCount = {
      ...count,
      shiftId: second.id,
      revision: (await drawerAt(evening, propertyId)).shift.revision,
    };

    await evening.drawer.submit(nextCount);
    await morning.drawer.accept({
      ...nextCount,
      revision: (await drawerAt(morning, propertyId)).shift.revision,
    });

    expect(await morning.drawer.open(opening)).toEqual(first);
    expect(await morning.drawer.submit(signed)).toEqual(first);
    expect(await evening.drawer.accept(acceptance)).toEqual(second);
    await expect(evening.drawer.open(opening)).rejects.toMatchObject({
      code: 'TAKEN',
      data: { field: 'requestId' },
    });
    await expect(morning.drawer.submit({ ...signed, note: 'Changed' })).rejects.toMatchObject({
      code: 'DRAWER_STATE',
    });
    await expect(evening.drawer.submit(signed)).rejects.toMatchObject({ code: 'DRAWER_STATE' });
    await expect(
      evening.drawer.accept({ ...acceptance, revision: acceptance.revision + 1 }),
    ).rejects.toMatchObject({ code: 'DRAWER_STATE' });
  });
});
