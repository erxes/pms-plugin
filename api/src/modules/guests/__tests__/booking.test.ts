import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addCustomer, coreCustomers, setCoreDown } from '#/test/fake-core.ts';
import { ALL, clientAs, hotel, newOrg, stayOf } from '#/test/helpers.ts';

describe('guests on a reservation', () => {
  it('normalizes contact details and links an existing customer by email', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    const returning = addCustomer(org, {
      firstName: 'Saraa',
      primaryEmail: 'returning@example.com',
    });

    const booking = await client.reservation.create({
      ...stayOf(place, 3, 4),
      guests: [
        { firstName: 'Different name', email: 'returning@example.com' },
        { firstName: '  Bat  ', lastName: '  Bold  ', phone: '  99112233  ' },
        { firstName: ' Nomin ', phone: '' },
      ],
    });

    const { guests } = await client.reservation.get({ id: booking.id });

    expect(guests.toSorted((left, right) => left.name.localeCompare(right.name))).toMatchObject([
      { name: 'Bat Bold', phone: '99112233', email: null, isPrimary: false },
      { name: 'Nomin', phone: null, email: null, isPrimary: false },
      { customerId: returning.id, name: 'Saraa', email: 'returning@example.com', isPrimary: true },
    ]);
    expect(coreCustomers(org)).toMatchObject([
      { id: returning.id },
      { firstName: 'Bat', lastName: 'Bold', primaryPhone: '99112233', primaryEmail: null },
      { firstName: 'Nomin', lastName: null, primaryPhone: null, primaryEmail: null },
    ]);
  });

  it.each([
    { problem: 'blank first name', guest: { firstName: '   ' } },
    { problem: 'long first name', guest: { firstName: 'a'.repeat(101) } },
    { problem: 'long last name', guest: { firstName: 'Bat', lastName: 'b'.repeat(101) } },
    { problem: 'short phone number', guest: { firstName: 'Bat', phone: '  12  ' } },
    { problem: 'long phone number', guest: { firstName: 'Bat', phone: '1'.repeat(41) } },
  ])('refuses an invalid guest before creating a customer ($problem)', async ({ guest }) => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    await expect(
      client.reservation.create({ ...stayOf(place, 3, 4), guests: [guest] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    expect(coreCustomers(org)).toEqual([]);
  });

  it('reuses a saved guest while core is down', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const saved = await client.guest.create({ firstName: 'Bat', preferences: 'Quiet room' });

    setCoreDown(org, true);

    const reservation = await client.reservation.create({
      ...stayOf(place, 3, 4),
      guests: [{ customerId: saved.customerId }, { customerId: saved.customerId }],
    });

    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      customerId: saved.customerId,
      guests: [
        { customerId: saved.customerId, name: 'Bat', preferences: 'Quiet room', isPrimary: true },
      ],
    });
  });

  it('does not link a customer from another organisation', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const other = addCustomer(newOrg(), { firstName: 'Bat' });

    await expect(
      client.reservation.create({
        ...stayOf(place, 3, 4),
        guests: [{ customerId: other.id }],
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'customer' } });
  });

  it('requires permission for document details supplied on a reservation', async () => {
    const org = newOrg();

    const desk = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.guestPersonal),
    );

    const place = await hotel(clientAs(org));
    const input = { ...stayOf(place, 3, 4), guests: [{ firstName: 'Bat', documentType: '' }] };

    await expect(desk.reservation.create(input)).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.guestPersonal },
      message: `You need the ${PERMISSIONS.guestPersonal} permission to set documentType`,
    });
    expect(coreCustomers(org)).toEqual([]);
    const saved = await desk.reservation.create({ ...input, guests: [{ firstName: 'Bat' }] });

    await expect(desk.reservation.get({ id: saved.id })).resolves.toMatchObject({
      guestName: 'Bat',
    });
  });
});
