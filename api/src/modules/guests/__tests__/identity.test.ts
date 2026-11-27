import { describe, expect, it } from 'vite-plus/test';
import { addCustomer, coreCustomer, coreCustomers } from '#/test/fake-core.ts';
import { Booked, Hold, holdFor } from '#/test/booking.ts';
import { clientAs, hotel, newOrg, stayOf } from '#/test/helpers.ts';
import { servedApp, websiteCaller, websiteKey } from '#/test/website.ts';

const call = websiteCaller(servedApp());

describe('who a guest is', () => {
  it('books a website guest as the customer with their email, not the one with their phone', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const key = await websiteKey(client, place.property.id);

    const other = addCustomer(org, {
      firstName: 'TEST',
      lastName: 'Website Booking',
      primaryEmail: 'tours-test@example.com',
      primaryPhone: '+97699000000',
    });

    const hold = Hold.parse((await call('/holds', key, holdFor(place, 'identity'))).body);

    const { status, body } = await call('/reservations', key, {
      holdId: hold.id,
      ratePlanId: place.plan.id,
      guest: {
        firstName: 'Qa',
        lastName: 'Claude',
        email: 'qa.claude+1@example.com',
        phone: '+97699000000',
      },
      idempotencyKey: 'identity-booking',
    });

    expect(status).toBe(200);

    const { items } = await client.reservation.list({ search: Booked.parse(body).number });
    const booked = coreCustomers(org).find((customer) => customer.id !== other.id);

    expect(items.map((item) => item.customerId)).toEqual([booked?.id]);
    expect(booked).toMatchObject({
      firstName: 'Qa',
      lastName: 'Claude',
      primaryEmail: 'qa.claude+1@example.com',
      primaryPhone: null,
      phones: [],
    });
    expect(coreCustomer(org, other.id)).toEqual(other);
  });

  it('links a guest typed at the desk to the customer with their email', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const byPhone = addCustomer(org, { firstName: 'Dorj', primaryPhone: '88003344' });
    const byEmail = addCustomer(org, { firstName: 'Bat', primaryEmail: 'bat@example.com' });

    const reservation = await client.reservation.create({
      ...stayOf(place, 3, 4),
      guests: [{ firstName: 'Bataa', email: 'bat@example.com', phone: '88003344' }],
    });

    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      customerId: byEmail.id,
    });
    expect(coreCustomer(org, byPhone.id)).toEqual(byPhone);
    expect(coreCustomer(org, byEmail.id)).toEqual(byEmail);
    expect(coreCustomers(org)).toHaveLength(2);
  });

  it("gives the email's customer the guest's phone when it has none and nobody else does", async () => {
    const org = newOrg();
    const client = clientAs(org);

    const saved = await client.guest.create({
      firstName: 'Saraa',
      email: 'saraa@example.com',
      phone: '99112233',
    });

    expect(saved).toMatchObject({ email: 'saraa@example.com', phone: '99112233' });
    expect(coreCustomer(org, saved.customerId)).toMatchObject({ primaryPhone: '99112233' });
  });

  it("adds a shared phone to the email's customer when it already has its own primary", async () => {
    const org = newOrg();

    const holder = addCustomer(org, { primaryPhone: '99112233' });

    const known = addCustomer(org, {
      firstName: 'Saraa',
      primaryEmail: 'saraa@example.com',
      emails: ['saraa@example.com'],
      primaryPhone: '88001122',
      phones: ['88001122'],
    });

    await expect(
      clientAs(org).guest.create({
        firstName: 'Saraa',
        email: 'saraa@example.com',
        phone: '99112233',
      }),
    ).resolves.toMatchObject({ customerId: known.id });
    expect(coreCustomer(org, known.id)).toMatchObject({
      primaryPhone: '88001122',
      phones: ['88001122', '99112233'],
    });
    expect(coreCustomer(org, holder.id)).toEqual(holder);
  });

  it('still finds a guest by phone alone when no email is given', async () => {
    const org = newOrg();
    const known = addCustomer(org, { firstName: 'Saraa', primaryPhone: '99112233' });

    await expect(
      clientAs(org).guest.create({ firstName: 'Sara', phone: '99112233' }),
    ).resolves.toMatchObject({ customerId: known.id });
  });
});

describe('finding a guest', () => {
  it('finds guests and their reservations by email or phone', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    await client.guest.create({ firstName: 'Nomin', email: 'nomin@example.com' });

    const reservation = await client.reservation.create({
      ...stayOf(place, 3, 4),
      guests: [{ firstName: 'Bat', email: 'bat.bold@example.com', phone: '88776655' }],
    });

    for (const search of ['bat.bold@example', '887766']) {
      await expect(client.guest.list({ search })).resolves.toMatchObject({
        items: [{ name: 'Bat' }],
      });
      await expect(client.reservation.list({ search })).resolves.toMatchObject({
        items: [{ id: reservation.id }],
      });
    }
  });

  it('finds a guest in the house by email or phone', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const staff = clientAs(org, ['pms.view', 'pms.service.view', 'pms.service.work']);

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 2),
      roomId: place.rooms[0]?.id,
      guests: [{ firstName: 'Bat', email: 'bat.bold@example.com', phone: '88776655' }],
      confirm: true,
    });

    await client.stay.checkIn({ reservationId: reservation.id });

    for (const search of ['bat.bold@example', '887766']) {
      await expect(staff.serviceOrder.inHouse({ search })).resolves.toMatchObject([
        { id: reservation.id },
      ]);
    }

    await expect(staff.serviceOrder.inHouse({ search: 'nobody@example' })).resolves.toEqual([]);
  });
});
