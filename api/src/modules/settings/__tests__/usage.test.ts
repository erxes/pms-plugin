import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { auditEntriesOf, clientAs, hotel, newOrg } from '#/test/helpers.ts';

describe('settings usage', () => {
  it('names the properties that set their own value and the next numbers', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);

    await client.property.update({
      id: place.property.id,
      checkInTime: '15:00',
      requireInspection: true,
    });

    const usage = await client.settings.usage();

    expect(usage.overrides.checkInTime).toEqual([
      { id: place.property.id, name: place.property.name },
    ]);
    expect(usage.overrides.requireInspection).toEqual([
      { id: place.property.id, name: place.property.name },
    ]);
    expect(usage.overrides.taxPercent).toEqual([]);
    expect(usage.next).toEqual({ folio: 1, maintenance: 1, check: 1 });

    await client.maintenance.create({
      propertyId: place.property.id,
      category: 'plumbing',
      description: 'The shower leaks',
    });

    await expect(client.settings.usage()).resolves.toMatchObject({ next: { maintenance: 2 } });
    await expect(clientAs(newOrg()).settings.usage()).resolves.toMatchObject({
      overrides: { checkInTime: [] },
    });
    await expect(clientAs(org, []).settings.usage()).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
  });
});

describe('settings overrides', () => {
  it('names the property behind each of its own hold, check-out and tax choices', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const named = [{ id: place.property.id, name: place.property.name }];

    await client.property.update({
      id: place.property.id,
      holdMinutes: 45,
      checkOutTime: '11:00',
      taxIncluded: false,
    });

    expect((await client.settings.usage()).overrides).toEqual({
      holdMinutes: named,
      checkInTime: [],
      checkOutTime: named,
      taxPercent: [],
      taxIncluded: named,
      requireInspection: [],
    });
  });
});

describe('changing settings', () => {
  it('audits the values before and the change asked for', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const before = await client.settings.get();

    await client.settings.update({ holdMinutes: 25 });

    expect(await auditEntriesOf(org)).toMatchObject([
      {
        action: 'pms.settings.updated',
        targetType: 'settings',
        targetId: 'pms',
        changes: {
          before: { holdMinutes: before.holdMinutes },
          after: { holdMinutes: 25 },
        },
      },
    ]);
  });

  it('refuses a payment method listed twice', async () => {
    const client = clientAs(newOrg());

    await expect(
      client.settings.update({ paymentMethods: ['cash', 'cash'] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      client.settings.update({ paymentMethods: ['cash', 'card'] }),
    ).resolves.toMatchObject({ paymentMethods: ['cash', 'card'] });
  });
});

describe('the signed-in member', () => {
  it('lists the PMS permissions the member holds and whether they may change things', async () => {
    const org = newOrg();
    const granted = [PERMISSIONS.reservationView, PERMISSIONS.reservationManage];

    expect(await clientAs(org, granted, 'user-1').settings.me()).toEqual({
      userId: 'user-1',
      permissions: granted,
      readOnly: false,
      properties: { all: false, propertyId: null },
    });
  });
});
