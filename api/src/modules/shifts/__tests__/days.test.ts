import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

afterEach(() => {
  vi.useRealTimers();
});

const at = (instant: string) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(instant));
};

/** An Ulaanbaatar hotel (UTC+8) with cash shifts on and one front desk drawer. */
const ulaanbaatar = async () => {
  const org = newOrg();
  const owner = clientAs(org);
  const place = await hotel(owner);
  const propertyId = place.property.id;

  await owner.property.update({ id: propertyId, timezone: 'Asia/Ulaanbaatar' });
  await owner.settings.update({ propertyId, cashShifts: true });
  const drawer = await owner.drawer.add({ propertyId, name: 'Front desk' });

  return { org, owner, propertyId, drawerId: drawer.id };
};

describe('the shifts of a day', () => {
  it('lists each shift with its counts, difference and totals', async () => {
    const { owner, propertyId, drawerId } = await ulaanbaatar();

    at('2026-03-10T01:00:00Z');
    const shift = await owner.shift.open({ propertyId, drawerId, counted: 0 });

    await owner.shift.cash({
      shiftId: shift.id,
      direction: 'in',
      amount: 50_000_00,
      note: 'Float',
    });
    await owner.shift.close({
      shiftId: shift.id,
      counted: 45_000_00,
      leftInDrawer: 45_000_00,
      reason: 'Short by 5 000',
    });

    expect(await owner.day.shifts({ propertyId, day: '2026-03-10' })).toEqual({
      currency: 'MNT',
      shifts: [
        expect.objectContaining({
          id: shift.id,
          drawerName: 'Front desk',
          closingExpected: 50_000_00,
          closingCounted: 45_000_00,
          closingReason: 'Short by 5 000',
          totals: [{ method: 'cash', currency: null, amount: 50_000_00 }],
        }),
      ],
    });
  });

  it('lists a night shift on the local day it opened', async () => {
    const { owner, propertyId, drawerId } = await ulaanbaatar();

    // 23:00 on the 10th in Ulaanbaatar, then 01:00 on the 11th.
    at('2026-03-10T15:00:00Z');
    const late = await owner.shift.open({ propertyId, drawerId, counted: 0 });

    at('2026-03-10T16:30:00Z');
    await owner.shift.close({ shiftId: late.id, counted: 0, leftInDrawer: 0 });

    at('2026-03-10T17:00:00Z');
    const early = await owner.shift.open({ propertyId, drawerId, counted: 0 });

    const ids = async (day: string) =>
      (await owner.day.shifts({ propertyId, day })).shifts.map(({ id }) => id);

    expect(await ids('2026-03-10')).toEqual([late.id]);
    expect(await ids('2026-03-11')).toEqual([early.id]);
  });

  it('needs the report permission', async () => {
    const { org, propertyId } = await ulaanbaatar();
    const desk = clientAs(org, [PERMISSIONS.view, PERMISSIONS.shiftWork]);

    await expect(desk.day.shifts({ propertyId, day: '2026-03-10' })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.reportView },
    });
  });
});
