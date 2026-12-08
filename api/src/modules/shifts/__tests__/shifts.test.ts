import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

const DESK = [PERMISSIONS.view, PERMISSIONS.shiftWork];

afterEach(() => {
  vi.useRealTimers();
});

const at = (instant: string) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(instant));
};

/** A UTC hotel with cash shifts on, a front desk drawer and a day and a night shift. */
const desk = async () => {
  const org = newOrg();
  const owner = clientAs(org);
  const place = await hotel(owner);
  const propertyId = place.property.id;

  await owner.settings.update({ propertyId, cashShifts: true });
  await owner.shiftPeriod.save({
    propertyId,
    periods: [
      { name: 'Day', startsAt: '08:00', endsAt: '20:00' },
      { name: 'Night', startsAt: '20:00', endsAt: '08:00' },
    ],
  });
  const drawer = await owner.drawer.add({ propertyId, name: 'Front desk' });

  return { org, owner, propertyId, drawer };
};

describe('cash drawer shifts', () => {
  it('opens a shift with the period of now and closes it with its count', async () => {
    const { org, propertyId, drawer } = await desk();
    const anna = clientAs(org, DESK, 'anna');

    at('2026-03-10T08:30:00Z');
    const opened = await anna.shift.open({ propertyId, drawerId: drawer.id, counted: 0 });

    expect(opened).toMatchObject({
      holderId: 'anna',
      drawerName: 'Front desk',
      periodName: 'Day',
      periodEndsAt: new Date('2026-03-10T20:00:00Z'),
      openingExpected: 0,
      openingCounted: 0,
      closedAt: null,
    });

    at('2026-03-10T20:05:00Z');
    const closed = await anna.shift.close({ shiftId: opened.id, counted: 0, leftInDrawer: 0 });

    expect(closed).toMatchObject({
      closedAt: new Date('2026-03-10T20:05:00Z'),
      closedBy: 'anna',
      closingExpected: 0,
      closingCounted: 0,
      leftInDrawer: 0,
    });
    await expect(anna.shift.current({ propertyId })).resolves.toBeNull();
  });

  it('names a night shift after the evening it started in', async () => {
    const { org, propertyId, drawer } = await desk();
    const anna = clientAs(org, DESK, 'anna');

    at('2026-03-11T02:00:00Z');
    const opened = await anna.shift.open({ propertyId, drawerId: drawer.id, counted: 0 });

    expect(opened).toMatchObject({
      periodName: 'Night',
      periodEndsAt: new Date('2026-03-11T08:00:00Z'),
    });
  });

  it('expects the next shift to find what the last one left', async () => {
    const { org, propertyId, drawer } = await desk();
    const anna = clientAs(org, DESK, 'anna');
    const bold = clientAs(org, DESK, 'bold');

    const first = await anna.shift.open({ propertyId, drawerId: drawer.id, counted: 0 });
    await anna.shift.cash({ shiftId: first.id, direction: 'in', amount: 80_000, note: 'Float' });

    const closed = await anna.shift.close({
      shiftId: first.id,
      counted: 80_000,
      leftInDrawer: 50_000,
    });

    const second = await bold.shift.open({ propertyId, drawerId: drawer.id, counted: 50_000 });

    expect(closed).toMatchObject({ closingExpected: 80_000, closingCounted: 80_000 });
    expect(second).toMatchObject({ openingExpected: 50_000, openingCounted: 50_000 });
  });

  it('needs a reason for a count that differs from what is expected', async () => {
    const { org, propertyId, drawer } = await desk();
    const anna = clientAs(org, DESK, 'anna');

    await expect(
      anna.shift.open({ propertyId, drawerId: drawer.id, counted: 1_000 }),
    ).rejects.toMatchObject({ code: 'REASON_REQUIRED' });

    const opened = await anna.shift.open({
      propertyId,
      drawerId: drawer.id,
      counted: 1_000,
      reason: 'Coins left from yesterday',
    });

    expect(opened).toMatchObject({
      openingExpected: 0,
      openingCounted: 1_000,
      openingReason: 'Coins left from yesterday',
    });
    await expect(
      anna.shift.close({ shiftId: opened.id, counted: 500, leftInDrawer: 0 }),
    ).rejects.toMatchObject({ code: 'REASON_REQUIRED' });
    await expect(
      anna.shift.close({ shiftId: opened.id, counted: 1_000, leftInDrawer: 2_000 }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('lets one member hold a drawer at a time', async () => {
    const { org, propertyId, drawer } = await desk();
    const members = ['anna', 'bold'].map((name) => clientAs(org, DESK, name));

    const results = await Promise.allSettled(
      members.map((member) => member.shift.open({ propertyId, drawerId: drawer.id, counted: 0 })),
    );

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(results.find((result) => result.status === 'rejected')).toMatchObject({
      reason: { code: 'DRAWER_TAKEN' },
    });
  });

  it('lets a member hold one shift at a time', async () => {
    const { org, owner, propertyId, drawer } = await desk();
    const bar = await owner.drawer.add({ propertyId, name: 'Bar' });
    const anna = clientAs(org, DESK, 'anna');

    await anna.shift.open({ propertyId, drawerId: drawer.id, counted: 0 });

    await expect(
      anna.shift.open({ propertyId, drawerId: bar.id, counted: 0 }),
    ).rejects.toMatchObject({ code: 'SHIFT_OPEN' });
  });

  it('refuses shifts when the property does not use them, or on a drawer turned off', async () => {
    const { org, owner, propertyId, drawer } = await desk();
    const anna = clientAs(org, DESK, 'anna');

    await owner.drawer.edit({ id: drawer.id, active: false });
    await expect(
      anna.shift.open({ propertyId, drawerId: drawer.id, counted: 0 }),
    ).rejects.toMatchObject({ code: 'DRAWER_OFF' });

    await owner.drawer.edit({ id: drawer.id, active: true });
    await owner.settings.update({ propertyId, cashShifts: false });
    await expect(
      anna.shift.open({ propertyId, drawerId: drawer.id, counted: 0 }),
    ).rejects.toMatchObject({ code: 'SHIFTS_OFF' });
  });

  it('keeps cash shifts on while a shift is open, so its cash is still counted', async () => {
    const { org, owner, propertyId, drawer } = await desk();
    const anna = clientAs(org, DESK, 'anna');
    const shift = await anna.shift.open({ propertyId, drawerId: drawer.id, counted: 0 });

    await expect(owner.settings.update({ propertyId, cashShifts: false })).rejects.toMatchObject({
      code: 'SHIFTS_IN_USE',
    });

    await anna.shift.close({ shiftId: shift.id, counted: 0, leftInDrawer: 0 });
    await expect(owner.settings.update({ propertyId, cashShifts: false })).resolves.toMatchObject({
      cashShifts: false,
    });
  });

  it('moves the expected cash with cash put in and taken out', async () => {
    const { org, propertyId, drawer } = await desk();
    const anna = clientAs(org, DESK, 'anna');

    const shift = await anna.shift.open({ propertyId, drawerId: drawer.id, counted: 0 });
    await anna.shift.cash({ shiftId: shift.id, direction: 'in', amount: 100_000, note: 'Float' });
    await anna.shift.cash({
      shiftId: shift.id,
      direction: 'out',
      amount: 30_000,
      note: 'Paid the laundry',
    });

    await expect(anna.shift.current({ propertyId })).resolves.toMatchObject({
      expectedCash: 70_000,
      totals: [{ method: 'cash', currency: null, amount: 70_000 }],
    });
    await expect(
      anna.shift.cash({ shiftId: shift.id, direction: 'out', amount: 80_000, note: 'Too much' }),
    ).rejects.toMatchObject({ code: 'NOT_ENOUGH_CASH' });
  });

  it('marks a shift past its period overdue and keeps it open', async () => {
    const { org, propertyId, drawer } = await desk();
    const anna = clientAs(org, DESK, 'anna');

    at('2026-03-10T19:00:00Z');
    await anna.shift.open({ propertyId, drawerId: drawer.id, counted: 0 });

    await expect(anna.shift.current({ propertyId })).resolves.toMatchObject({ overdue: false });

    at('2026-03-10T21:00:00Z');
    await expect(anna.shift.current({ propertyId })).resolves.toMatchObject({
      overdue: true,
      closedAt: null,
    });
  });

  it('lets a supervisor close an absent member’s shift with a reason', async () => {
    const { org, propertyId, drawer } = await desk();
    const anna = clientAs(org, DESK, 'anna');
    const bold = clientAs(org, DESK, 'bold');
    const boss = clientAs(org, [...DESK, PERMISSIONS.shiftManage], 'boss');

    const shift = await anna.shift.open({ propertyId, drawerId: drawer.id, counted: 0 });

    await expect(
      bold.shift.close({ shiftId: shift.id, counted: 0, leftInDrawer: 0 }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(
      boss.shift.close({ shiftId: shift.id, counted: 0, leftInDrawer: 0 }),
    ).rejects.toMatchObject({ code: 'REASON_REQUIRED' });

    const closed = await boss.shift.close({
      shiftId: shift.id,
      counted: 0,
      leftInDrawer: 0,
      reason: 'Anna went home sick',
    });

    expect(closed).toMatchObject({
      holderId: 'anna',
      closedBy: 'boss',
      closingReason: 'Anna went home sick',
    });
  });

  it('shows members their own shifts and supervisors everyone’s', async () => {
    const { org, owner, propertyId, drawer } = await desk();
    const bar = await owner.drawer.add({ propertyId, name: 'Bar' });
    const anna = clientAs(org, DESK, 'anna');
    const bold = clientAs(org, DESK, 'bold');

    at('2026-03-10T09:00:00Z');
    const own = await anna.shift.open({ propertyId, drawerId: drawer.id, counted: 0 });
    await bold.shift.open({ propertyId, drawerId: bar.id, counted: 0 });

    const range = { propertyId, from: '2026-03-10', to: '2026-03-10' };
    const mine = await anna.shift.list(range);
    const all = await owner.shift.list(range);

    expect(mine.items.map((shift) => shift.holderId)).toEqual(['anna']);
    expect(all.items.map((shift) => shift.holderId).toSorted()).toEqual(['anna', 'bold']);
    await expect(bold.shift.get({ id: own.id })).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(owner.shift.get({ id: own.id })).resolves.toMatchObject({
      id: own.id,
      movements: [],
    });
  });
});
