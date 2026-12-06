import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { reservations } from '#/db/schema/reservations.ts';
import {
  ALL,
  clientAs,
  type Client,
  daysFromNow,
  eventsOf,
  guest,
  type Hotel,
  hotel,
  newOrg,
  NIGHT,
  stayOf,
} from '#/test/helpers.ts';

const arriving = (client: Client, place: Hotel, nights = 2, roomIndex = 0) =>
  client.reservation.create({
    ...stayOf(place, 0, nights),
    roomId: place.rooms[roomIndex]?.id,
    guests: [guest],
    confirm: true,
  });

describe('stays', () => {
  it('checks a guest in: a stay starts, the room is occupied, the nights are charged', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const reservation = await arriving(client, place);
    const stay = await client.stay.checkIn({ reservationId: reservation.id, idVerified: true });

    expect(stay).toMatchObject({ status: 'in_house', roomId: place.rooms[0]?.id });

    const detail = await client.reservation.get({ id: reservation.id });

    expect(detail.status).toBe('checked_in');
    expect(detail.stay?.id).toBe(stay.id);
    expect(detail.folio.totals).toMatchObject({ charges: 2 * NIGHT, balance: 2 * NIGHT });
    await expect(client.room.get({ id: place.rooms[0]?.id ?? '' })).resolves.toMatchObject({
      state: 'occupied',
    });

    const checkedIn = (await eventsOf(org)).find((event) => event.type === 'pms.stay.checked_in');

    expect(detail.guests[0]?.customerId).toBeTruthy();
    expect(checkedIn?.subject_id).toBe(detail.guests[0]?.customerId);
    expect(checkedIn?.payload).toMatchObject({ stayId: stay.id, reservationId: reservation.id });
  });

  it('refuses a check-in without a room, a guest or a clean room', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);
    const reservation = await client.reservation.create({ ...stayOf(place, 0, 1), confirm: true });
    const checkIn = () => client.stay.checkIn({ reservationId: reservation.id });

    await expect(checkIn()).rejects.toMatchObject({ code: 'ROOM_REQUIRED' });

    const roomId = place.rooms[0]?.id ?? '';

    await client.reservation.assignRoom({ id: reservation.id, roomId });
    await client.room.setStatus({ id: roomId, status: 'vacant_dirty' });
    await expect(checkIn()).rejects.toMatchObject({ code: 'ROOM_NOT_READY' });

    await client.room.setStatus({ id: roomId, status: 'vacant_clean' });
    await expect(checkIn()).rejects.toMatchObject({ code: 'GUEST_REQUIRED' });

    await client.reservation.addGuest({ reservationId: reservation.id, guest });
    await expect(checkIn()).resolves.toMatchObject({ status: 'in_house' });

    const later = await client.reservation.create({
      ...stayOf(place, 3, 4),
      roomId: place.rooms[1]?.id,
      guests: [guest],
      confirm: true,
    });

    await expect(client.stay.checkIn({ reservationId: later.id })).rejects.toMatchObject({
      code: 'TOO_EARLY',
    });
  });

  it('keeps a room move on the reservation and frees the first room', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const [first, second] = place.rooms;
    const reservation = await arriving(client, place);
    const stay = await client.stay.checkIn({ reservationId: reservation.id });

    const moved = await client.stay.move({
      id: stay.id,
      roomId: second?.id ?? '',
      reason: 'Noisy neighbours',
    });

    expect(moved.roomId).toBe(second?.id);

    const { rooms } = await client.stay.get({ id: stay.id });

    expect(rooms.map((room) => [room.roomId, room.toAt === null, room.reason])).toEqual([
      [first?.id, false, 'Check-in'],
      [second?.id, true, 'Noisy neighbours'],
    ]);
    await expect(client.room.get({ id: first?.id ?? '' })).resolves.toMatchObject({
      state: 'vacant_dirty',
    });
    await expect(client.room.get({ id: second?.id ?? '' })).resolves.toMatchObject({
      state: 'occupied',
    });
    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      roomId: second?.id,
    });
    expect(
      (await eventsOf(org))
        .filter((event) => event.type.startsWith('pms.stay.'))
        .map((event) => [event.type, event.entity_type, event.entity_id]),
    ).toEqual([
      ['pms.stay.checked_in', 'pms.reservation', reservation.id],
      ['pms.stay.room_moved', 'pms.reservation', reservation.id],
    ]);
  });

  it('will not move a guest into a room someone else has', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client);

    const stay = await client.stay.checkIn({
      reservationId: (await arriving(client, place, 2, 0)).id,
    });

    await arriving(client, place, 2, 1);

    await expect(
      client.stay.move({ id: stay.id, roomId: place.rooms[1]?.id ?? '' }),
    ).rejects.toMatchObject({ code: 'ROOM_TAKEN' });
  });

  it('checks a guest out only when the folio is paid, then asks for cleaning', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const reservation = await arriving(client, place, 1);
    const stay = await client.stay.checkIn({ reservationId: reservation.id });
    const { folio } = await client.reservation.get({ id: reservation.id });

    await expect(client.stay.checkOut({ id: stay.id })).rejects.toMatchObject({
      code: 'BALANCE_DUE',
      data: { balance: NIGHT },
    });

    await client.payment.record({
      folioId: folio.id,
      method: 'cash',
      amount: NIGHT,
      reference: 'RCPT-77',
    });

    const departure = await client.stay.checkOut({ id: stay.id });

    expect(departure).toMatchObject({
      status: 'checked_out',
    });
    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      status: 'checked_out',
      folio: { status: 'closed', totals: { balance: 0 } },
    });
    await expect(client.room.get({ id: place.rooms[0]?.id ?? '' })).resolves.toMatchObject({
      state: 'vacant_dirty',
    });

    const { items } = await client.housekeeping.list({ propertyId: place.property.id });

    expect(items).toMatchObject([
      { type: 'checkout', status: 'open', roomId: place.rooms[0]?.id, stayId: stay.id },
    ]);
    const events = await eventsOf(org);
    const [room] = place.rooms;

    expect(events.find((event) => event.type === 'pms.stay.checked_out')).toMatchObject({
      entity_type: 'pms.reservation',
      entity_id: reservation.id,
      link: `/pms/reservations/${reservation.id}?property=${place.property.id}`,
      subject_type: 'customer',
      subject_id: reservation.customerId,
      summary: `Checked out of room ${room?.number} (${reservation.number})`,
      payload: {
        stayId: stay.id,
        roomId: room?.id,
        late: false,
        balance: 0,
        checkedOutAt: departure.checkedOutAt?.toISOString(),
      },
    });
    expect(events.findLast((event) => event.type === 'pms.room.status_changed')).toMatchObject({
      link: `/pms/rooms/${room?.id}?property=${place.property.id}`,
      payload: { reason: `Check-out ${reservation.number}` },
    });
    expect(events.find((event) => event.type === 'pms.housekeeping.task_created')).toMatchObject({
      link: `/pms/housekeeping/${items[0]?.id}?property=${place.property.id}`,
    });
    expect(events.find((event) => event.type === 'pms.folio.balance_changed')).toMatchObject({
      entity_type: 'pms.folio',
      link: `/pms/folios/${folio.id}?property=${place.property.id}`,
    });
    await expect(client.stay.checkOut({ id: stay.id })).rejects.toMatchObject({
      code: 'WRONG_STATUS',
      data: { status: 'checked_out' },
    });
  });

  it('charges only the nights stayed when a guest leaves early', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const reservation = await arriving(client, place, 4);
    const stay = await client.stay.checkIn({ reservationId: reservation.id });

    await client.stay.checkOut({ id: stay.id, leaveBalance: true });

    const after = await client.reservation.get({ id: reservation.id });

    expect(after.checkOut).toBe(daysFromNow(1));
    expect(after.folio.totals.charges).toBe(NIGHT);
    await expect(
      client.availability.search(stayOf(place, 1, 4)).then(({ items }) => items[0]?.available),
    ).resolves.toBe(1);
  });

  it('extends a stay only while the room stays free', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const reservation = await arriving(client, place, 2);
    const stay = await client.stay.checkIn({ reservationId: reservation.id });

    await client.reservation.create({ ...stayOf(place, 4, 6), confirm: true });

    await client.stay.extend({ id: stay.id, checkOut: daysFromNow(4) });

    const extended = await client.reservation.get({ id: reservation.id });

    expect(extended.checkOut).toBe(daysFromNow(4));
    expect(extended.folio.totals.charges).toBe(4 * NIGHT);
    await expect(
      client.stay.extend({ id: stay.id, checkOut: daysFromNow(5) }),
    ).rejects.toMatchObject({ code: 'NO_AVAILABILITY' });
  });

  it('lets only a member with the folio close permission check out with a balance', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client);
    const reservation = await arriving(client, place, 1);
    const stay = await client.stay.checkIn({ reservationId: reservation.id });

    const frontDesk = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.folioClose),
    );

    await expect(
      frontDesk.stay.checkOut({ id: stay.id, leaveBalance: true }),
    ).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      message: `You need the ${PERMISSIONS.folioClose} permission to check out with a balance`,
      data: { permission: PERMISSIONS.folioClose },
    });
    await expect(client.stay.checkOut({ id: stay.id, leaveBalance: true })).resolves.toMatchObject({
      status: 'checked_out',
    });
    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      folio: { status: 'open', totals: { balance: NIGHT } },
    });
  });

  it('keeps the same share of the discount when a guest leaves early', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 3),
      roomId: place.rooms[0]?.id,
      guests: [guest],
      discount: 150_000,
      confirm: true,
    });

    const stay = await client.stay.checkIn({ reservationId: reservation.id });

    await client.stay.checkOut({ id: stay.id, leaveBalance: true });

    const after = await client.reservation.get({ id: reservation.id });

    expect(after.checkOut).toBe(daysFromNow(1));
    expect(after.price).toMatchObject({ roomTotal: NIGHT, discount: 50_000 });
    expect(after.totalAmount).toBe(50_000);
    expect(after.folio.totals).toMatchObject({ charges: 50_000, balance: 50_000 });
  });

  it('reopens a folio closed during the stay when leaving early takes nights off it', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const reservation = await arriving(client, place, 3);
    const stay = await client.stay.checkIn({ reservationId: reservation.id });
    const { folio } = await client.reservation.get({ id: reservation.id });

    await client.payment.record({ folioId: folio.id, method: 'cash', amount: 3 * NIGHT });
    await client.folio.setClosed({ id: folio.id, closed: true });

    await client.stay.checkOut({ id: stay.id });

    const after = await client.folio.get({ id: folio.id });

    // Two nights are owed back, on a folio the desk sees as open.
    expect(after.status).toBe('open');
    expect(after.totals).toMatchObject({ charges: NIGHT, paid: 3 * NIGHT, balance: -2 * NIGHT });
    expect(after.items.filter((item) => item.voidedAt)).toHaveLength(2);
  });

  it('checks a late arrival into a room whose block ended before today', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 2);
    const roomId = place.rooms[0]?.id ?? '';

    const reservation = await client.reservation.create({
      ...stayOf(place, 0, 2),
      guests: [guest],
      confirm: true,
    });

    // The guest was due yesterday. The API takes no check-in in the past, so the row is moved.
    await withOrg(org, (tx) =>
      tx
        .update(reservations)
        .set({ checkIn: daysFromNow(-1) })
        .where(eq(reservations.id, reservation.id)),
    );

    // Out of order yesterday only, and never released by hand.
    await expect(
      client.room.block({ roomId, fromDate: daysFromNow(-1), toDate: daysFromNow(0) }),
    ).resolves.toMatchObject({ toDate: daysFromNow(0), releasedAt: null });

    await expect(
      client.stay.checkIn({ reservationId: reservation.id, roomId }),
    ).resolves.toMatchObject({ status: 'in_house', roomId });
  });
});
