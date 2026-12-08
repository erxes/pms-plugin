import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { clientAs, eventsOf, hotel, newOrg } from '#/test/helpers.ts';

const DESK = [PERMISSIONS.view, PERMISSIONS.shiftWork];

/** A hotel with cash shifts on and one drawer. */
const drawerOn = async () => {
  const org = newOrg();
  const owner = clientAs(org);
  const { property } = await hotel(owner);

  await owner.settings.update({ propertyId: property.id, cashShifts: true });
  const drawer = await owner.drawer.add({ propertyId: property.id, name: 'Front desk' });

  return { org, propertyId: property.id, drawer };
};

describe('a shift’s activity', () => {
  it('puts opening, cash moves and closing on the shift’s activity', async () => {
    const { org, propertyId, drawer } = await drawerOn();
    const anna = clientAs(org, DESK, 'anna');
    const shift = await anna.shift.open({ propertyId, drawerId: drawer.id, counted: 0 });

    await anna.shift.cash({ shiftId: shift.id, direction: 'in', amount: 100_000, note: 'Float' });
    await anna.shift.close({
      shiftId: shift.id,
      counted: 90_000,
      leftInDrawer: 50_000,
      reason: 'Short',
    });

    const events = (await eventsOf(org)).filter((event) => event.entity_type === 'pms.cash_shift');

    expect(events.map((event) => [event.type, event.entity_id])).toEqual([
      ['pms.cash_shift.opened', shift.id],
      ['pms.cash_shift.cash_moved', shift.id],
      ['pms.cash_shift.closed', shift.id],
    ]);
    expect(events[1]?.payload).toMatchObject({ direction: 'in', amount: 100_000, note: 'Float' });
    expect(events[2]?.payload).toMatchObject({
      expected: 100_000,
      counted: 90_000,
      difference: -10_000,
      leftInDrawer: 50_000,
      reason: 'Short',
    });
  });
});
