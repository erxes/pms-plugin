import { ORPCError } from '@orpc/server';
import { describe, expect, it, onTestFinished, vi } from 'vite-plus/test';
import { addCustomer, coreCustomer, coreCustomers, fakeCore } from '#/test/fake-core.ts';
import { Booked, Hold, holdFor } from '#/test/booking.ts';
import { clientAs, hotel, newOrg, stayOf } from '#/test/helpers.ts';
import { servedApp, websiteCaller, websiteKey } from '#/test/website.ts';

const call = websiteCaller(servedApp());

const refuseCustomerUpdate = (org: string, error: Error) => {
  const core = fakeCore.forOrg(org);
  const scoped = vi.spyOn(fakeCore, 'forOrg').mockReturnValue(core);

  onTestFinished(() => scoped.mockRestore());
  vi.spyOn(core.customers, 'update').mockRejectedValue(error);
};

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

    const { items } = await client.reservation.list({
      propertyId: place.property.id,
      search: Booked.parse(body).number,
    });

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

  it('books with an existing contact even when core cannot write a phone', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const email = 'saraa@example.com';
    const phone = '99112233';
    const known = addCustomer(org, { primaryEmail: email, primaryPhone: phone, phones: [phone] });

    refuseCustomerUpdate(org, new Error('Core unavailable'));

    for (const contact of [{ email }, { email, phone }]) {
      await expect(
        client.reservation.create({
          ...stayOf(place, 3, 4),
          guests: [{ firstName: 'Saraa', ...contact }],
        }),
      ).resolves.toMatchObject({ customerId: known.id });
    }
  });

  it.each([
    { failure: new Error('Core unavailable'), code: 'SERVICE_UNAVAILABLE' },
    {
      failure: new ORPCError('TAKEN', { status: 409, data: { field: 'primaryEmail' } }),
      code: 'TAKEN',
    },
    { failure: new ORPCError('NOT_FOUND', { status: 404 }), code: 'NOT_FOUND' },
  ])('does not book when updating the phone fails with $code', async ({ failure, code }) => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);

    refuseCustomerUpdate(org, failure);

    await expect(
      client.reservation.create({
        ...stayOf(place, 3, 4),
        guests: [{ firstName: 'Saraa', email: 'saraa@example.com', phone: '99112233' }],
      }),
    ).rejects.toMatchObject({ code });
    await expect(client.reservation.list({ propertyId: place.property.id })).resolves.toMatchObject(
      { items: [] },
    );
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
  it('finds a reservation and an in-house stay by either person’s contact details', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const staff = clientAs(org, ['pms.property.view', 'pms.service.view', 'pms.service.work']);

    const booker = await client.guest.create({
      firstName: 'Nomin',
      email: 'nomin@example.com',
      phone: '99001122',
    });

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 2),
      roomId: place.rooms[0]?.id,
      customerId: booker.customerId,
      guests: [{ firstName: 'Bat', email: 'bat.bold@example.com', phone: '88776655' }],
      confirm: true,
    });

    const contacts = [
      ['nomin@example', 'Nomin'],
      ['990011', 'Nomin'],
      ['bat.bold@example', 'Bat'],
      ['887766', 'Bat'],
    ] as const;

    for (const [search, name] of contacts) {
      await expect(client.guest.list({ search })).resolves.toMatchObject({ items: [{ name }] });
      await expect(
        client.reservation.list({ propertyId: place.property.id, search }),
      ).resolves.toMatchObject({
        items: [{ id: reservation.id }],
      });
    }

    await client.stay.checkIn({ reservationId: reservation.id });

    for (const [search] of contacts) {
      await expect(
        staff.serviceOrder.inHouse({ propertyId: place.property.id, search }),
      ).resolves.toMatchObject([{ id: reservation.id }]);
    }

    const search = 'nobody@example';

    await expect(
      client.reservation.list({ propertyId: place.property.id, search }),
    ).resolves.toMatchObject({ items: [] });
    await expect(
      staff.serviceOrder.inHouse({ propertyId: place.property.id, search }),
    ).resolves.toEqual([]);
  });
});
