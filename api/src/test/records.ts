import { randomUUID } from 'node:crypto';
import { withOrg } from '#/db/client.ts';
import { channelBookings } from '#/db/schema/channelBookings.ts';
import type { OwnedKind } from '#/modules/access/records.ts';
import { channexAccount } from './fake-channex.ts';
import { addProduct } from './fake-core.ts';
import { type Client, daysFromNow, guest, type Hotel, stayOf } from './helpers.ts';

// One record of every kind a property owns, made through the API where one makes it. Tests that
// use `recordsIn` call `fakeChannex()`, since connecting a channel asks Channex.

const rooms = async (client: Client, place: Hotel) => {
  const roomId = place.rooms[1]?.id ?? '';
  const propertyId = place.property.id;
  const { items } = await client.rate.list({ ratePlanId: place.plan.id });
  const block = await client.room.block({ roomId, fromDate: daysFromNow(30), reason: 'Paint' });

  const restriction = await client.restriction.create({
    propertyId,
    dateFrom: daysFromNow(40),
    dateTo: daysFromNow(40),
    stopSell: true,
  });

  const pricingRule = await client.pricingRule.create({
    propertyId,
    name: 'Long stay',
    kind: 'room',
    settings: { method: 'percent', value: 10 },
  });

  const hold = await client.inventoryHold.create({
    propertyId,
    roomTypeId: place.roomType.id,
    checkIn: daysFromNow(10),
    checkOut: daysFromNow(12),
  });

  return {
    roomType: place.roomType.id,
    room: roomId,
    roomBlock: block.id,
    ratePlan: place.plan.id,
    rate: items[0]?.id ?? '',
    restriction: restriction.id,
    pricingRule: pricingRule.id,
    hold: hold.id,
  };
};

/** An in-house reservation with its stay, folio, a charge, a payment, a group and a note. */
const bookings = async (client: Client, place: Hotel) => {
  const booked = await client.reservation.create({
    ...stayOf(place, 0, 1),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: booked.id });

  const { stay, folio } = await client.reservation.get({ id: booked.id });
  const folioId = folio?.id ?? '';

  const item = await client.folio.addCharge({
    folioId,
    kind: 'fee',
    description: 'Minibar',
    unitPrice: 500,
  });

  const payment = await client.payment.record({ folioId, method: 'cash', amount: 500 });

  const { groupId } = await client.reservation.createGroup({
    ...stayOf(place, 20, 21),
    groupName: 'Choir',
    stage: 'confirm',
    rooms: [guest, guest].map(() => ({
      roomTypeId: place.roomType.id,
      ratePlanId: place.plan.id,
      guest,
    })),
  });

  const note = await client.note.add({
    subject: { type: 'reservation', id: booked.id },
    propertyId: place.property.id,
    body: 'Late arrival',
  });

  const approval = await client.approval.request({
    requestId: crypto.randomUUID(),
    propertyId: place.property.id,
    reason: 'Overpaid',
    action: { type: 'payment.refund', paymentId: payment.id, amount: 100 },
  });

  return {
    reservation: booked.id,
    approval: approval.id,
    group: groupId,
    stay: stay?.id ?? '',
    note: note.id,
    folio: folioId,
    folioItem: item.id,
    payment: payment.id,
  };
};

const operations = async (org: string, client: Client, place: Hotel, reservationId: string) => {
  const propertyId = place.property.id;
  const roomId = place.rooms[0]?.id ?? '';
  const task = await client.housekeeping.create({ roomId, type: 'touch_up' });
  const order = await client.maintenance.create({ propertyId, description: 'The shower leaks' });
  const product = await addProduct(org, { name: `Massage ${randomUUID()}`, price: 1000 });
  const service = await client.service.create({ propertyId, productId: product.id });
  const serviceOrder = await client.serviceOrder.create({ reservationId, serviceId: service.id });

  return {
    housekeepingTask: task.id,
    maintenanceOrder: order.id,
    service: service.id,
    serviceOrder: serviceOrder.id,
  };
};

const restaurant = async (client: Client, place: Hotel) => {
  const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Restaurant' });
  const hall = await client.outlet.addHall({ outletId: outlet.id, name: 'Terrace' });
  const [table] = await client.outlet.addTables({ outletId: outlet.id, names: ['1'] });
  const item = await client.outlet.addItem({ outletId: outlet.id, name: 'Soup', price: 1000 });
  const check = await client.check.open({ outletId: outlet.id });
  const line = await client.check.addLine({ checkId: check.id, itemId: item.id });
  const startsAt = new Date(Date.UTC(2030, 0, 15, 12));

  const booking = await client.tableBooking.create({
    guestName: 'Bat',
    guestPhone: '99112233',
    partySize: 2,
    hallId: table?.hallId ?? '',
    tableIds: [table?.id ?? ''],
    startsAt,
    endsAt: new Date(startsAt.getTime() + 60 * 60 * 1000),
  });

  return {
    outlet: outlet.id,
    hall: hall.id,
    item: item.id,
    check: check.id,
    checkLine: line.id,
    tableBooking: booking.id,
  };
};

/** A channel connection, and a booking it took, stored as the intake stores one. */
const channels = async (org: string, client: Client, place: Hotel) => {
  await client.channel.saveKey({ environment: 'sandbox', key: channexAccount() });

  const { id } = await client.channel.connect({ propertyId: place.property.id, mode: 'create' });
  const externalId = randomUUID();
  const revisedAt = new Date();

  const [booking] = await withOrg(org, (tx) =>
    tx
      .insert(channelBookings)
      .values({
        orgId: org,
        connectionId: id,
        externalId,
        revisionId: externalId,
        revisedAt,
        ota: 'BDC',
        otaReference: externalId,
        status: 'new',
        booking: {
          revisionId: externalId,
          externalId,
          externalPropertyId: null,
          ota: 'BDC',
          otaName: 'Booking.com',
          otaReference: externalId,
          status: 'new',
          revisedAt: revisedAt.toISOString(),
          currency: 'MNT',
          amount: 0,
          cancellationFee: 0,
          commission: null,
          prepaid: false,
          guest: { ...guest, email: '', phone: '', country: '', language: '' },
          rooms: [],
          notes: '',
        },
      })
      .returning({ id: channelBookings.id }),
  );

  return { connection: id, channelBooking: booking?.id ?? '' };
};

const shifts = async (client: Client, place: Hotel) => {
  const propertyId = place.property.id;
  const drawer = await client.drawer.add({ propertyId, name: 'Front desk' });

  await client.settings.update({ propertyId, cashShifts: true });
  const shift = await client.shift.open({ propertyId, drawerId: drawer.id, counted: 0 });

  // One member holds one open shift, and the same member fills every property.
  await client.shift.close({ shiftId: shift.id, counted: 0, leftInDrawer: 0 });

  return { drawer: drawer.id, shift: shift.id };
};

/** The id of one record of each kind in `place`, made by `client`, who works there. */
export const recordsIn = async (
  org: string,
  client: Client,
  place: Hotel,
): Promise<Record<OwnedKind, string>> => {
  const booked = await bookings(client, place);

  return {
    ...(await rooms(client, place)),
    ...booked,
    ...(await operations(org, client, place, booked.reservation)),
    ...(await restaurant(client, place)),
    ...(await channels(org, client, place)),
    ...(await shifts(client, place)),
  };
};
