import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { clientAs, hotel, newOrg } from '#/test/helpers.ts';

const DESK = [PERMISSIONS.view, PERMISSIONS.shiftWork];

describe('cash drawers', () => {
  it('adds, renames and lists drawers per property', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const other = await hotel(client);
    const propertyId = place.property.id;

    const desk = await client.drawer.add({ propertyId, name: 'Front desk' });
    await client.drawer.add({ propertyId, name: 'Bar' });
    await client.drawer.add({ propertyId: other.property.id, name: 'Front desk' });
    await client.drawer.edit({ id: desk.id, name: 'Reception' });

    const { items } = await client.drawer.list({ propertyId });

    expect(items.map((drawer) => [drawer.name, drawer.active, drawer.openShift])).toEqual([
      ['Bar', true, null],
      ['Reception', true, null],
    ]);
  });

  it('shows what each drawer should hold: the cash the last shift left in it', async () => {
    const client = clientAs(newOrg());
    const { property } = await hotel(client);
    const propertyId = property.id;

    await client.settings.update({ propertyId, cashShifts: true });
    const desk = await client.drawer.add({ propertyId, name: 'Front desk' });
    await client.drawer.add({ propertyId, name: 'Bar' });
    const first = await client.shift.open({ propertyId, drawerId: desk.id, counted: 0 });

    await client.shift.cash({ shiftId: first.id, direction: 'in', amount: 80_000, note: 'Float' });
    await client.shift.close({ shiftId: first.id, counted: 80_000, leftInDrawer: 50_000 });

    const { items } = await client.drawer.list({ propertyId });

    expect(items.map((drawer) => [drawer.name, drawer.expected])).toEqual([
      ['Bar', 0],
      ['Front desk', 50_000],
    ]);
  });

  it('refuses a second drawer by the same name in a property', async () => {
    const client = clientAs(newOrg());
    const { property } = await hotel(client);

    await client.drawer.add({ propertyId: property.id, name: 'Front desk' });

    await expect(
      client.drawer.add({ propertyId: property.id, name: 'front desk' }),
    ).rejects.toMatchObject({ code: 'TAKEN', data: { field: 'name' } });
  });

  it('lets only shift managers add drawers', async () => {
    const org = newOrg();
    const { property } = await hotel(clientAs(org));
    const desk = clientAs(org, DESK, 'desk');

    await expect(
      desk.drawer.add({ propertyId: property.id, name: 'Front desk' }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(desk.drawer.list({ propertyId: property.id })).resolves.toEqual({ items: [] });
  });
});

describe('shift periods', () => {
  it('saves the schedule in order and keeps a night shift that ends the next day', async () => {
    const client = clientAs(newOrg());
    const { property } = await hotel(client);
    const propertyId = property.id;

    await client.shiftPeriod.save({
      propertyId,
      periods: [
        { name: 'Day', startsAt: '08:00', endsAt: '20:00' },
        { name: 'Night', startsAt: '20:00', endsAt: '08:00' },
      ],
    });
    await client.shiftPeriod.save({
      propertyId,
      periods: [
        { name: 'Morning', startsAt: '07:00', endsAt: '15:00' },
        { name: 'Evening', startsAt: '15:00', endsAt: '23:00' },
        { name: 'Night', startsAt: '23:00', endsAt: '07:00' },
      ],
    });

    const { items } = await client.shiftPeriod.list({ propertyId });

    expect(items.map(({ name, startsAt, endsAt }) => [name, startsAt, endsAt])).toEqual([
      ['Morning', '07:00', '15:00'],
      ['Evening', '15:00', '23:00'],
      ['Night', '23:00', '07:00'],
    ]);
  });

  it('refuses a shift that starts when it ends', async () => {
    const client = clientAs(newOrg());
    const { property } = await hotel(client);

    await expect(
      client.shiftPeriod.save({
        propertyId: property.id,
        periods: [{ name: 'All day', startsAt: '08:00', endsAt: '08:00' }],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});
