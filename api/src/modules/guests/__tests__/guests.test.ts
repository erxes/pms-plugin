import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addCustomer, coreCustomers, setCoreDown } from '#/test/fake-core.ts';
import { clientAs, daysFromNow, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const FUTURE = { message: "Birth date can't be in the future" };

describe('guests', () => {
  it('refuses a birth date in the future, however the guest is saved', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const birthDate = daysFromNow(2);

    await expect(client.guest.create({ ...guest, birthDate })).rejects.toMatchObject(FUTURE);

    const saved = await client.guest.create({ ...guest, birthDate: '1990-05-01' });

    await expect(
      client.guest.update({ customerId: saved.customerId, birthDate }),
    ).rejects.toMatchObject(FUTURE);
    await expect(
      client.reservation.create({ ...stayOf(place, 3, 4), guests: [{ ...guest, birthDate }] }),
    ).rejects.toMatchObject(FUTURE);
    await expect(client.guest.get({ customerId: saved.customerId })).resolves.toMatchObject({
      birthDate: '1990-05-01',
    });
  });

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

  it('hides passport details from a member without the permission', async () => {
    const org = newOrg();
    const client = clientAs(org);

    const created = await client.guest.create({
      ...guest,
      documentType: 'passport',
      documentNumber: 'E1234567',
    });

    const reader = clientAs(org, [PERMISSIONS.guestView]);

    await expect(client.guest.get({ customerId: created.customerId })).resolves.toMatchObject({
      documentNumber: 'E1234567',
      personalHidden: false,
    });
    await expect(reader.guest.get({ customerId: created.customerId })).resolves.toMatchObject({
      name: 'Bat Bold',
      documentNumber: '',
      personalHidden: true,
    });
  });

  it('saves nothing when erxes customers cannot be reached', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    setCoreDown(org, true);

    await expect(
      client.reservation.create({ ...stayOf(place, 3, 4), guests: [guest] }),
    ).rejects.toMatchObject({ code: 'SERVICE_UNAVAILABLE' });

    setCoreDown(org, false);

    await expect(client.reservation.list({})).resolves.toMatchObject({ items: [] });
  });
});
