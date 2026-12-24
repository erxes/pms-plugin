import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { ALL, auditEntriesOf, clientAs, hotel, newOrg } from '#/test/helpers.ts';

describe('settings usage', () => {
  it('shows the next folio, work order and check numbers', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const propertyId = place.property.id;

    expect(await client.settings.usage({ propertyId })).toEqual({
      next: { folio: 1, maintenance: 1, check: 1 },
    });

    await client.maintenance.create({
      propertyId,
      category: 'plumbing',
      description: 'The shower leaks',
    });

    await expect(client.settings.usage({ propertyId })).resolves.toMatchObject({
      next: { maintenance: 2 },
    });
    await expect(clientAs(org, []).settings.usage({ propertyId })).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
  });
});

describe('changing settings', () => {
  it('audits the values before and the change asked for', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { property } = await hotel(client, 1);
    const before = await client.settings.get({ propertyId: property.id });

    await client.settings.update({ propertyId: property.id, holdMinutes: 25 });

    const audits = await auditEntriesOf(org);

    expect(audits.filter((entry) => entry.action === 'pms.settings.updated')).toMatchObject([
      {
        action: 'pms.settings.updated',
        targetType: 'settings',
        targetId: property.id,
        changes: {
          before: { holdMinutes: before.holdMinutes },
          after: { holdMinutes: 25 },
        },
      },
    ]);
  });

  it('refuses a payment method listed twice', async () => {
    const client = clientAs(newOrg());
    const propertyId = (await hotel(client, 1)).property.id;

    await expect(
      client.settings.update({ propertyId, paymentMethods: ['cash', 'cash'] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(
      client.settings.update({ propertyId, paymentMethods: ['cash', 'card'] }),
    ).resolves.toMatchObject({ paymentMethods: ['cash', 'card'] });
  });
});

describe('the signed-in member', () => {
  it('names the member and lists the PMS permissions they hold and whether they may change things', async () => {
    const org = newOrg();
    const granted = [PERMISSIONS.reservationView, PERMISSIONS.reservationManage];
    const place = await hotel(clientAs(org, ALL, `owner-${org}`, 'owner'));

    // Their PMS role grants `granted` in the organisation's only hotel.
    expect(await clientAs(org, granted, 'user-1').settings.me()).toEqual({
      orgId: org,
      userId: 'user-1',
      permissions: granted,
      readOnly: false,
      properties: { all: false, propertyId: place.property.id },
      outletIds: null,
      mtoConnected: false,
    });
  });
});
