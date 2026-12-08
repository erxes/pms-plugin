import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { clientAs, eventsOf, hotel, newOrg } from '#/test/helpers.ts';

const DESK = [PERMISSIONS.view, PERMISSIONS.shiftWork];

/** A tugrik hotel with cash shifts on that also takes dollars, and a front desk drawer. */
const desk = async () => {
  const org = newOrg();
  const owner = clientAs(org);
  const place = await hotel(owner);
  const propertyId = place.property.id;

  await owner.settings.update({ propertyId, cashShifts: true, cashCurrencies: ['USD'] });

  const drawer = await owner.drawer.add({ propertyId, name: 'Front desk' });
  const anna = clientAs(org, DESK, 'anna');

  return { org, propertyId, drawer, anna };
};

/** Anna opens an empty drawer and puts $100 in it. */
const withDollars = async () => {
  const { org, propertyId, drawer, anna } = await desk();

  const shift = await anna.shift.open({
    propertyId,
    drawerId: drawer.id,
    counted: 0,
    foreign: [{ currency: 'USD', counted: 0 }],
  });

  await anna.shift.cash({
    shiftId: shift.id,
    direction: 'in',
    currency: 'USD',
    amount: 10_000,
    note: 'Exchange float',
  });

  return { org, propertyId, drawer, anna, shift };
};

describe('foreign cash on shifts', () => {
  it('counts dollars apart from tugrik', async () => {
    const { propertyId, anna, shift } = await withDollars();

    await expect(anna.shift.current({ propertyId })).resolves.toMatchObject({
      expectedCash: 0,
      expectedForeign: [{ currency: 'USD', amount: 10_000 }],
    });

    await expect(
      anna.shift.close({
        shiftId: shift.id,
        counted: 0,
        leftInDrawer: 0,
        foreign: [{ currency: 'USD', counted: 10_000, leftInDrawer: 0 }],
      }),
    ).resolves.toMatchObject({
      foreignCounts: [
        {
          currency: 'USD',
          openingExpected: 0,
          openingCounted: 0,
          closingExpected: 10_000,
          closingCounted: 10_000,
          leftInDrawer: 0,
        },
      ],
      expectedForeign: [{ currency: 'USD', amount: 10_000 }],
    });
  });

  it('needs every currency counted to open and close', async () => {
    const { propertyId, drawer, anna } = await desk();

    await expect(
      anna.shift.open({ propertyId, drawerId: drawer.id, counted: 0 }),
    ).rejects.toMatchObject({ code: 'COUNT_REQUIRED', data: { currency: 'USD' } });

    const shift = await anna.shift.open({
      propertyId,
      drawerId: drawer.id,
      counted: 0,
      foreign: [{ currency: 'USD', counted: 0 }],
    });

    await expect(
      anna.shift.close({ shiftId: shift.id, counted: 0, leftInDrawer: 0 }),
    ).rejects.toMatchObject({ code: 'COUNT_REQUIRED', data: { currency: 'USD' } });
  });

  it('asks why dollars are short, and says so on the shift’s activity', async () => {
    const { org, anna, shift } = await withDollars();

    const close = {
      shiftId: shift.id,
      counted: 0,
      leftInDrawer: 0,
      foreign: [{ currency: 'USD', counted: 9_000, leftInDrawer: 0 }],
    };

    await expect(anna.shift.close(close)).rejects.toMatchObject({ code: 'REASON_REQUIRED' });
    await expect(
      anna.shift.close({ ...close, reason: 'A $10 note is missing' }),
    ).resolves.toMatchObject({
      foreignCounts: [{ currency: 'USD', closingExpected: 10_000, closingCounted: 9_000 }],
    });

    const events = (await eventsOf(org)).filter((event) => event.entity_type === 'pms.cash_shift');

    expect(events.map((event) => event.payload)).toEqual([
      expect.objectContaining({ foreign: 'USD 0 counted, 0 expected' }),
      expect.objectContaining({ direction: 'in', currency: 'USD', amount: 10_000 }),
      expect.objectContaining({
        currency: 'MNT',
        foreign: 'USD 90 counted, 100 expected',
        reason: 'A $10 note is missing',
      }),
    ]);
  });

  it('leaves dollars in the drawer for the next shift', async () => {
    const { propertyId, drawer, anna, shift } = await withDollars();

    await anna.shift.close({
      shiftId: shift.id,
      counted: 0,
      leftInDrawer: 0,
      foreign: [{ currency: 'USD', counted: 10_000, leftInDrawer: 5_000 }],
    });

    const open = { propertyId, drawerId: drawer.id, counted: 0 };

    await expect(
      anna.shift.open({ ...open, foreign: [{ currency: 'USD', counted: 0 }] }),
    ).rejects.toMatchObject({ code: 'REASON_REQUIRED' });
    await expect(
      anna.shift.open({ ...open, foreign: [{ currency: 'USD', counted: 5_000 }] }),
    ).resolves.toMatchObject({
      foreignCounts: [{ currency: 'USD', openingExpected: 5_000, openingCounted: 5_000 }],
      expectedForeign: [{ currency: 'USD', amount: 5_000 }],
    });
  });

  it('takes out only the dollars the drawer holds, and only a currency it takes', async () => {
    const { anna, shift } = await withDollars();
    const out = { shiftId: shift.id, direction: 'out' as const, note: 'Paid the guide' };

    await expect(
      anna.shift.cash({ ...out, currency: 'USD', amount: 10_001 }),
    ).rejects.toMatchObject({ code: 'NOT_ENOUGH_CASH', data: { cash: 10_000 } });
    await expect(anna.shift.cash({ ...out, currency: 'EUR', amount: 100 })).rejects.toMatchObject({
      code: 'CURRENCY_OFF',
      data: { currency: 'EUR' },
    });
    await expect(
      anna.shift.cash({ ...out, currency: 'USD', amount: 10_000 }),
    ).resolves.toMatchObject({ expectedForeign: [{ currency: 'USD', amount: 0 }] });
  });
});
