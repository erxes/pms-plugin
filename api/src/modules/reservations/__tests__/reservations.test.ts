import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { todayIn } from '#/lib/dates.ts';
import { addCustomer } from '#/test/fake-core.ts';
import {
  auditOf,
  clientAs,
  daysFromNow,
  eventsOf,
  guest,
  hotel,
  letHoldsRunOut,
  newOrg,
  NIGHT,
  stayOf,
} from '#/test/helpers.ts';

describe('reservations', () => {
  it('takes a reservation from pending to confirmed, with its price and folio', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const agent = addCustomer(org, { firstName: 'Tour', lastName: 'Agent' });

    const reservation = await client.reservation.create({
      ...stayOf(place, 3, 6),
      adults: 2,
      guests: [guest],
      customerId: agent.id,
    });

    expect(reservation).toMatchObject({
      number: `RS-${todayIn('UTC').replaceAll('-', '')}-0001`,
      status: 'pending',
      roomId: null,
      currency: 'MNT',
      totalAmount: 3 * NIGHT,
    });
    expect(reservation.heldUntil).not.toBeNull();

    const confirmed = await client.reservation.confirm({ id: reservation.id });

    expect(confirmed.status).toBe('confirmed');
    expect(confirmed.heldUntil).toBeNull();

    const detail = await client.reservation.get({ id: reservation.id });

    expect(detail.guestName).toBe('Bat Bold');
    expect(detail.guests).toMatchObject([{ name: 'Bat Bold', isPrimary: true }]);
    expect(detail.folio).toMatchObject({ status: 'open', totals: { charges: 0, balance: 0 } });
    expect(detail.stay).toBeNull();

    const events = (await eventsOf(org)).filter((event) => event.entity_type === 'pms.reservation');

    expect(events.map((event) => event.type)).toEqual([
      'pms.reservation.created',
      'pms.reservation.confirmed',
    ]);
    expect(events[1]?.subject_id).toBe(agent.id);
    expect(events[1]?.payload).toMatchObject({
      reservationId: reservation.id,
      checkIn: daysFromNow(3),
      checkOut: daysFromNow(6),
    });
  });

  it('returns the first reservation when the same request comes twice', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const request = { ...stayOf(place, 3, 5), confirm: true, idempotencyKey: 'order-12345' };

    const first = await client.reservation.create(request);
    const second = await client.reservation.create(request);

    expect(second.id).toBe(first.id);
    await expect(client.reservation.list({ propertyId: place.property.id })).resolves.toMatchObject(
      { items: [{ id: first.id }] },
    );
  });

  it('reprices changed dates and refuses dates that are sold', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const reservation = await client.reservation.create({ ...stayOf(place, 3, 5), confirm: true });

    await client.reservation.create({ ...stayOf(place, 7, 9), confirm: true });

    const longer = await client.reservation.modify({
      id: reservation.id,
      checkOut: daysFromNow(7),
    });

    expect(longer).toMatchObject({ checkOut: daysFromNow(7), totalAmount: 4 * NIGHT });
    await expect(
      client.reservation.modify({ id: reservation.id, checkOut: daysFromNow(8) }),
    ).rejects.toMatchObject({ code: 'NO_AVAILABILITY' });
    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      checkOut: daysFromNow(7),
    });
  });

  it('cancels with the fee of the policy and gives the room back', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);

    await client.ratePlan.update({
      id: place.plan.id,
      cancellationPolicy: [
        { withinDays: 7, penaltyPercent: 50 },
        { withinDays: 1, penaltyPercent: 100 },
      ],
    });

    const reservation = await client.reservation.create({ ...stayOf(place, 5, 7), confirm: true });

    const cancelled = await client.reservation.cancel({
      id: reservation.id,
      reason: 'Plans changed',
    });

    expect(cancelled).toMatchObject({ status: 'cancelled', cancelReason: 'Plans changed' });
    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      folio: { totals: { charges: NIGHT, balance: NIGHT } },
    });
    await expect(
      client.availability.search(stayOf(place, 5, 7)).then(({ items }) => items[0]?.available),
    ).resolves.toBe(1);
    await expect(
      client.reservation.cancel({ id: reservation.id, reason: 'Again' }),
    ).rejects.toMatchObject({ code: 'WRONG_STATUS' });

    const cancelledEvent = (await eventsOf(org)).find(
      (event) => event.type === 'pms.reservation.cancelled',
    );

    expect(cancelledEvent?.payload).toMatchObject({ fee: NIGHT, reason: 'Plans changed' });
    expect((await auditOf(org)).map((entry) => entry.action)).toContain(
      'pms.reservation.cancelled',
    );
  });

  it('marks a guest who never came as a no-show and charges the first night', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const tomorrow = await client.reservation.create({ ...stayOf(place, 1, 3), confirm: true });

    await expect(client.reservation.noShow({ id: tomorrow.id })).rejects.toMatchObject({
      code: 'NOT_ARRIVED',
    });
    await client.reservation.cancel({ id: tomorrow.id, reason: 'Test' });

    const today = await client.reservation.create({ ...stayOf(place, 0, 2), confirm: true });

    await expect(client.reservation.noShow({ id: today.id })).resolves.toMatchObject({
      status: 'no_show',
    });
    await expect(client.reservation.get({ id: today.id })).resolves.toMatchObject({
      folio: { totals: { charges: NIGHT } },
    });
    expect((await eventsOf(org)).map((event) => event.type)).toContain('pms.reservation.no_show');
  });

  it('does not confirm a reservation whose room went to someone else', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const roomId = place.rooms[0]?.id;
    const slow = await client.reservation.create({ ...stayOf(place, 3, 5), roomId });

    await letHoldsRunOut(org);
    await client.reservation.create({ ...stayOf(place, 4, 6), roomId, confirm: true });

    await expect(client.reservation.confirm({ id: slow.id })).rejects.toMatchObject({
      code: 'NO_AVAILABILITY',
    });
  });

  it('shows one organisation nothing of another', async () => {
    const ours = clientAs(newOrg());
    const theirs = clientAs(newOrg());
    const place = await hotel(ours, 1);
    const reservation = await ours.reservation.create({ ...stayOf(place, 3, 5), confirm: true });

    await expect(theirs.property.list()).resolves.toEqual({ items: [] });
    await expect(theirs.reservation.list({ propertyId: place.property.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
      data: { record: 'property' },
    });
    await expect(theirs.reservation.get({ id: reservation.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      theirs.reservation.cancel({ id: reservation.id, reason: 'Not mine' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(theirs.reservation.create(stayOf(place, 8, 9))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(theirs.availability.search(stayOf(place, 3, 5))).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(ours.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      status: 'confirmed',
    });
  });

  it('asks for the permission of each step', async () => {
    const org = newOrg();
    const place = await hotel(clientAs(org), 1);
    const agent = clientAs(org, [PERMISSIONS.view, PERMISSIONS.reservationView]);
    const seller = clientAs(org, [PERMISSIONS.reservationView, PERMISSIONS.reservationManage]);
    const forbidden = { code: 'NOT_ALLOWED' };

    await expect(agent.reservation.create(stayOf(place, 3, 5))).rejects.toMatchObject(forbidden);
    await expect(
      seller.reservation.create({ ...stayOf(place, 3, 5), confirm: true }),
    ).rejects.toMatchObject(forbidden);
    await expect(
      seller.reservation.create({ ...stayOf(place, 3, 5), discount: 1000 }),
    ).rejects.toMatchObject(forbidden);

    const reservation = await seller.reservation.create(stayOf(place, 3, 5));

    await expect(seller.reservation.confirm({ id: reservation.id })).rejects.toMatchObject(
      forbidden,
    );
    await expect(
      seller.reservation.cancel({ id: reservation.id, reason: 'No' }),
    ).rejects.toMatchObject(forbidden);
    await expect(agent.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      status: 'pending',
    });
    await expect(seller.property.get({ id: place.property.id })).rejects.toMatchObject(forbidden);
    await expect(seller.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      propertyTimezone: place.property.timezone,
    });
  });

  it('shows no guest on a booking made without one, as check-in does', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const ana = addCustomer(org, { firstName: 'Ana', lastName: 'Testova' });

    const reservation = await client.reservation.create({
      ...stayOf(place, 3, 4),
      customerId: ana.id,
    });

    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      customerId: ana.id,
      customerName: 'Ana Testova',
      guestName: null,
    });
    await expect(client.reservation.list({ propertyId: place.property.id })).resolves.toMatchObject(
      { items: [{ id: reservation.id, guestName: null }] },
    );

    await client.reservation.addGuest({ reservationId: reservation.id, guest });

    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      guestName: 'Bat Bold',
    });
  });

  it('finds a reservation by the customer who booked it or stays on it', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const agent = addCustomer(org, { firstName: 'Tour', lastName: 'Agent' });
    const other = addCustomer(org, { firstName: 'Someone', lastName: 'Else' });

    const reservation = await client.reservation.create({
      ...stayOf(place, 3, 4),
      customerId: agent.id,
      guests: [guest],
    });

    const { guests } = await client.reservation.get({ id: reservation.id });

    const of = (customerId: string) =>
      client.reservation.list({ propertyId: place.property.id, customerId });

    await expect(of(agent.id)).resolves.toMatchObject({ items: [{ id: reservation.id }] });
    await expect(of(guests[0]?.customerId ?? '')).resolves.toMatchObject({
      items: [{ id: reservation.id }],
    });
    await expect(of(other.id)).resolves.toMatchObject({ items: [] });

    await client.reservation.setCustomer({ id: reservation.id, customerId: other.id });

    await expect(of(agent.id)).resolves.toMatchObject({ items: [] });
    await expect(of(other.id)).resolves.toMatchObject({
      items: [{ id: reservation.id, customerName: 'Someone Else' }],
    });
  });
});
