import { ORPCError } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addCustomer, coreCustomers, refuseNextInCore, setCoreDown } from '#/test/fake-core.ts';
import { ALL, clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

describe('guests', () => {
  it('links the erxes customer who has that phone instead of making a second person', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const known = addCustomer(org, { firstName: 'Saraa', primaryPhone: '99112233' });

    const saved = await client.guest.create({
      firstName: 'Sara',
      phone: '99112233',
      nationality: 'MN',
    });

    expect(saved).toMatchObject({ customerId: known.id, name: 'Saraa', nationality: 'MN' });
    expect(coreCustomers(org)).toHaveLength(1);
  });

  it('makes an erxes customer for a guest nobody has met, with or without a phone', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    const reservation = await client.reservation.create({
      ...stayOf(place, 3, 4),
      guests: [
        { firstName: 'Bat', lastName: 'Bold', email: 'bat@example.com' },
        { firstName: 'Nomin' },
      ],
    });

    const { guests, customerId } = await client.reservation.get({ id: reservation.id });

    expect(coreCustomers(org).map((customer) => customer.firstName)).toEqual(['Bat', 'Nomin']);
    expect(guests.map((person) => person.customerId)).toEqual(
      coreCustomers(org).map((customer) => customer.id),
    );
    expect(customerId).toBe(guests[0]?.customerId);
  });

  it('keeps its own fields when the same customer is linked again', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    const saved = await client.guest.create({
      ...guest,
      phone: '88001122',
      documentType: 'passport',
      documentNumber: 'E1234567',
      preferences: 'High floor',
    });

    await client.reservation.create({
      ...stayOf(place, 3, 4),
      guests: [{ firstName: 'Bat', phone: '88001122', preferences: 'Quiet room' }],
    });

    await expect(client.guest.get({ customerId: saved.customerId })).resolves.toMatchObject({
      documentNumber: 'E1234567',
      preferences: 'Quiet room',
    });
    await expect(client.guest.list({})).resolves.toMatchObject({ items: [{ name: 'Bat Bold' }] });
  });

  it("keeps a known customer's passport when someone else is typed with their phone", async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    const dorj = await client.guest.create({
      firstName: 'Dorj',
      phone: '88003344',
      nationality: 'MN',
      documentType: 'passport',
      documentNumber: 'E1111111',
    });

    await client.reservation.create({
      ...stayOf(place, 3, 4),
      guests: [
        {
          firstName: 'Bat',
          phone: '88003344',
          nationality: 'US',
          documentType: 'id_card',
          documentNumber: 'X9999999',
        },
      ],
    });

    await expect(client.guest.get({ customerId: dorj.customerId })).resolves.toMatchObject({
      nationality: 'MN',
      documentType: 'passport',
      documentNumber: 'E1111111',
    });
  });

  it('hides passport details from a member without the permission', async () => {
    const org = newOrg();
    const client = clientAs(org);

    const created = await client.guest.create({
      ...guest,
      documentType: 'passport',
      documentNumber: 'E1234567',
    });

    const reader = clientAs(org, [PERMISSIONS.guestView, PERMISSIONS.propertyAll]);

    await expect(client.guest.get({ customerId: created.customerId })).resolves.toMatchObject({
      documentNumber: 'E1234567',
      personalHidden: false,
    });
    await expect(reader.guest.get({ customerId: created.customerId })).resolves.toMatchObject({
      name: 'Bat Bold',
      documentType: '',
      documentNumber: '',
      personalHidden: true,
    });
  });

  it("passes erxes's refusal of a guest on with its code and field", async () => {
    const org = newOrg();
    const client = clientAs(org);

    refuseNextInCore(
      org,
      new ORPCError('TAKEN', {
        status: 409,
        message: 'That email belongs to another customer',
        data: { field: 'primaryEmail' },
      }),
    );

    await expect(
      client.guest.create({ firstName: 'Saraa', email: 'saraa@example.com' }),
    ).rejects.toMatchObject({ status: 409, code: 'TAKEN', data: { field: 'primaryEmail' } });
    await expect(client.guest.list({})).resolves.toMatchObject({ items: [] });
  });

  it('saves nothing when erxes customers cannot be reached', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    setCoreDown(org, true);

    await expect(
      client.reservation.create({ ...stayOf(place, 3, 4), guests: [guest] }),
    ).rejects.toMatchObject({ status: 503, code: 'SERVICE_UNAVAILABLE' });

    setCoreDown(org, false);

    await expect(client.reservation.list({ propertyId: place.property.id })).resolves.toMatchObject(
      { items: [] },
    );
  });

  it('will not let a member who cannot see passport details clear them', async () => {
    const org = newOrg();

    const saved = await clientAs(org).guest.create({
      firstName: 'Bat',
      documentType: 'passport',
      documentNumber: 'E1234567',
    });

    const withoutPersonal = clientAs(
      org,
      Object.values(PERMISSIONS).filter((action) => action !== PERMISSIONS.guestPersonal),
    );

    await expect(
      withoutPersonal.guest.update({
        customerId: saved.customerId,
        documentType: '',
        documentNumber: '',
      }),
    ).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.guestPersonal },
    });
    await expect(
      withoutPersonal.guest.update({ customerId: saved.customerId, preferences: 'Late arrival' }),
    ).resolves.toMatchObject({ preferences: 'Late arrival', personalHidden: true });
    await expect(clientAs(org).guest.get({ customerId: saved.customerId })).resolves.toMatchObject({
      documentNumber: 'E1234567',
    });
  });
});

describe('guest.import', () => {
  it('keeps the day the guest was first added in the old system', async () => {
    const client = clientAs(newOrg());

    const saved = await client.guest.import({
      firstName: 'Saraa',
      phone: '99001122',
      createdAt: new Date('2025-07-01T04:00:00Z'),
    });

    expect(saved.createdAt).toEqual(new Date('2025-07-01T04:00:00Z'));
    await expect(client.guest.list({})).resolves.toMatchObject({
      items: [{ customerId: saved.customerId, createdAt: new Date('2025-07-01T04:00:00Z') }],
    });
  });

  it('never moves a known guest to a later day, and adds nobody twice', async () => {
    const org = newOrg();
    const client = clientAs(org);

    const first = await client.guest.import({
      firstName: 'Bat',
      createdAt: new Date('2025-03-01T00:00:00Z'),
    });

    const again = await client.guest.import({
      customerId: first.customerId,
      createdAt: new Date('2026-01-01T00:00:00Z'),
    });

    expect(again).toMatchObject({
      customerId: first.customerId,
      createdAt: new Date('2025-03-01T00:00:00Z'),
    });
    expect(coreCustomers(org)).toHaveLength(1);
  });

  it('needs the import permission', async () => {
    const clerk = clientAs(
      newOrg(),
      ALL.filter((action) => action !== PERMISSIONS.reservationImport),
    );

    await expect(
      clerk.guest.import({ firstName: 'Bat', createdAt: new Date('2025-03-01T00:00:00Z') }),
    ).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.reservationImport },
    });
  });
});
