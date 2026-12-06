import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { ALL, clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const without = (permission: string) => ALL.filter((action) => action !== permission);

const refused = (permission: string, what: string) => ({
  code: 'NOT_ALLOWED',
  message: `You need the ${permission} permission to ${what}`,
  data: { permission },
});

describe('making a reservation', () => {
  it('asks for the price override to give a discount', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const clerk = clientAs(org, without(PERMISSIONS.priceOverride));

    await expect(
      clerk.reservation.create({ ...stayOf(place, 1, 2), discount: 5000 }),
    ).rejects.toMatchObject(refused(PERMISSIONS.priceOverride, 'give a discount'));
    await expect(clerk.reservation.create(stayOf(place, 1, 2))).resolves.toMatchObject({
      status: 'pending',
    });
  });

  it('keeps the room of a hold it uses, even when asked not to hold', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const { ratePlanId, ...dates } = stayOf(place, 3, 4);
    const hold = await client.inventoryHold.create(dates);

    const kept = await client.reservation.create({
      ...dates,
      ratePlanId,
      holdId: hold.id,
      hold: false,
    });

    const loose = await client.reservation.create({ ...stayOf(place, 3, 4), hold: false });

    expect(kept.heldUntil).not.toBeNull();
    expect(loose.heldUntil).toBeNull();
  });

  it('requires confirmation permission even when the member opts out of a pending hold', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const dates = stayOf(place, 3, 4);
    const clerk = clientAs(org, without(PERMISSIONS.reservationConfirm));

    await expect(
      clerk.reservation.create({ ...dates, hold: false, confirm: true }),
    ).rejects.toMatchObject(refused(PERMISSIONS.reservationConfirm, 'confirm a reservation'));
    await client.reservation.create({ ...dates, hold: false, confirm: true });
    await expect(client.accommodation.quote(dates)).resolves.toMatchObject({ available: 0 });
    await expect(
      client.reservation.create({ ...dates, hold: false, confirm: true, discount: 1_000_000 }),
    ).rejects.toMatchObject({ code: 'NO_AVAILABILITY', data: { nights: [dates.checkIn] } });
    expect((await client.reservation.list({ propertyId: place.property.id })).items).toHaveLength(
      1,
    );
  });

  it('asks to make reservations before turning a hold into one', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const { ratePlanId, ...dates } = stayOf(place, 2, 3);
    const hold = await client.inventoryHold.create(dates);

    await expect(
      clientAs(org, without(PERMISSIONS.reservationManage)).inventoryHold.confirm({
        id: hold.id,
        ratePlanId,
      }),
    ).rejects.toMatchObject(refused(PERMISSIONS.reservationManage, 'make a reservation'));
  });
});

describe('duplicating a reservation', () => {
  it('puts the original and its copy in a new group named after the original', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const booker = addCustomer(org, { firstName: 'Saran', lastName: 'Dorj' });

    const original = await client.reservation.create({
      ...stayOf(place, 2, 4),
      customerId: booker.id,
      guests: [guest],
    });

    const copy = await client.reservation.duplicate({ id: original.id });
    const grouped = await client.reservation.get({ id: original.id });

    expect(copy.groupId).toEqual(expect.any(String));
    expect(copy).toMatchObject({
      groupName: `Group ${original.number}`,
      customerId: booker.id,
      checkIn: original.checkIn,
      checkOut: original.checkOut,
    });
    expect(grouped).toMatchObject({ groupId: copy.groupId, groupName: `Group ${original.number}` });
    expect((await client.reservation.get({ id: copy.id })).guests).toEqual([]);
  });

  it('keeps an existing group and its name, unless a new name is given', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 3);

    const original = await client.reservation.create({
      ...stayOf(place, 2, 4),
      groupName: 'Wedding',
    });

    const first = await client.reservation.duplicate({ id: original.id });
    const second = await client.reservation.duplicate({ id: original.id, groupName: 'Choir' });

    expect(first).toMatchObject({ groupName: 'Wedding', customerId: null });
    expect(second).toMatchObject({ groupId: first.groupId, groupName: 'Choir' });
    await expect(client.reservation.get({ id: original.id })).resolves.toMatchObject({
      groupId: first.groupId,
      groupName: 'Choir',
    });
  });
});
