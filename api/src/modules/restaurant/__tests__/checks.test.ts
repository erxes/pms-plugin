import { describe, expect, it } from 'vite-plus/test';
import { addProduct, editProduct } from '#/test/fake-core.ts';
import { payInvoice } from '#/test/fake-payments.ts';
import { auditOf, type Client, clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const STAFF = ['pms.property.view', 'pms.check.view', 'pms.check.work'];

/** A hotel with a restaurant selling soup and tea, and one guest in room 101. */
const restaurant = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client);
  const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Restaurant' });
  const product = await addProduct(org, { name: 'Soup', kind: 'service', price: 15_000_00 });
  const soup = await client.outlet.addItem({ outletId: outlet.id, productId: product.id });
  const tea = await client.outlet.addItem({ outletId: outlet.id, name: 'Tea', price: 3_000_00 });

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 2),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  return { org, client, place, outlet, soup, tea, reservation };
};

const checkWith = async (client: Client, outletId: string, itemIds: string[]) => {
  const check = await client.check.open({ outletId, covers: 2 });

  for (const itemId of itemIds) await client.check.addLine({ checkId: check.id, itemId });

  return check;
};

describe('outlets and their menus', () => {
  it('sells core products at the outlet’s price and follows their names', async () => {
    const { org, client, outlet, soup, tea } = await restaurant();

    expect(soup).toMatchObject({ name: 'Soup', price: 15_000_00, currency: 'MNT', active: true });
    expect(tea).toMatchObject({ name: 'Tea', price: 3_000_00 });

    await editProduct(org, soup.productId, { name: 'Tomato soup' });
    await client.outlet.updateItem({ id: tea.id, name: 'Green tea', price: 3_500_00 });

    const menu = await client.outlet.items({ outletId: outlet.id });

    expect(menu.map(({ name, price }) => ({ name, price }))).toEqual([
      { name: 'Green tea', price: 3_500_00 },
      { name: 'Soup', price: 15_000_00 },
    ]);
    await expect(
      client.outlet.addItem({ outletId: outlet.id, productId: soup.productId }),
    ).rejects.toMatchObject({ code: 'TAKEN', data: { field: 'productId' } });
    await expect(
      clientAs(newOrg()).outlet.list({ propertyId: outlet.propertyId }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'property' } });
    await expect(
      clientAs(org, STAFF).outlet.create({ propertyId: outlet.propertyId, name: 'Bar' }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED', data: { permission: 'pms.outlet.manage' } });
  });
});

describe('checks', () => {
  it('charges a check to the guest’s room, one folio line per dish, once', async () => {
    const { org, client, outlet, soup, tea, reservation } = await restaurant();
    const staff = clientAs(org, STAFF);
    const check = await checkWith(staff, outlet.id, [soup.id, soup.id, tea.id]);

    const open = await staff.check.get({ id: check.id });

    expect(open.lines.map(({ name, quantity }) => ({ name, quantity }))).toEqual([
      { name: 'Soup', quantity: 2 },
      { name: 'Tea', quantity: 1 },
    ]);
    expect(open.total).toBe(33_000_00);

    const [inHouse] = await staff.check.inHouse({ propertyId: outlet.propertyId });

    expect(inHouse?.id).toBe(reservation.id);

    const charged = await staff.check.chargeToRoom({ id: check.id, reservationId: reservation.id });

    expect(charged).toMatchObject({
      status: 'closed',
      reservationId: reservation.id,
      reservationNumber: reservation.number,
      roomNumber: '101',
      guestName: 'Bat Bold',
    });

    const { folio } = await client.reservation.get({ id: reservation.id });
    const { items } = await client.folio.get({ id: folio.id });

    expect(
      items
        .filter((item) => item.sourceType === 'check_line')
        .map(({ description, quantity, amount }) => ({ description, quantity, amount }))
        .toSorted((a, b) => a.description.localeCompare(b.description)),
    ).toEqual([
      { description: 'Soup', quantity: 2, amount: 30_000_00 },
      { description: 'Tea', quantity: 1, amount: 3_000_00 },
    ]);
    expect(charged.folioId).toBe(folio.id);
    // The stay's folio holds the room too: the check shows what it is due, not the stay's balance.
    await expect(staff.check.get({ id: check.id })).resolves.toMatchObject({
      due: 33_000_00,
      paid: null,
      balance: null,
    });
    await expect(
      staff.check.chargeToRoom({ id: check.id, reservationId: reservation.id }),
    ).rejects.toMatchObject({ code: 'WRONG_STATUS', data: { status: 'closed' } });
    await expect(staff.check.addLine({ checkId: check.id, itemId: tea.id })).rejects.toMatchObject({
      code: 'WRONG_STATUS',
    });
  });

  it('bills a walk-in guest on a folio of its own that closes once paid', async () => {
    const { org, client, outlet, tea } = await restaurant();
    const check = await checkWith(client, outlet.id, [tea.id, tea.id]);
    const billed = await client.check.bill({ id: check.id });

    expect(billed).toMatchObject({ status: 'closed', reservationId: null });

    const folioId = billed.folioId ?? '';
    const folio = await client.folio.get({ id: folioId });

    expect(folio).toMatchObject({
      reservationId: null,
      reservationNumber: null,
      status: 'open',
      totals: { balance: 6_000_00 },
    });

    const request = await client.payment.request({ folioId });

    payInvoice(org, request.invoiceId ?? '');
    await client.payment.refresh({ paymentId: request.id });

    await expect(client.folio.get({ id: folioId })).resolves.toMatchObject({
      status: 'closed',
      totals: { balance: 0 },
    });

    const second = await checkWith(client, outlet.id, [tea.id]);
    const { folioId: cashFolio } = await client.check.bill({ id: second.id });

    await client.payment.record({ folioId: cashFolio ?? '', method: 'cash', amount: 3_000_00 });

    await expect(client.folio.get({ id: cashFolio ?? '' })).resolves.toMatchObject({
      status: 'closed',
    });

    const { items } = await client.folio.list({ propertyId: outlet.propertyId, unsettled: false });

    expect(items.map((item) => item.id)).toEqual(expect.arrayContaining([folioId, cashFolio]));
  });

  it('refuses an empty check, a guest not in the house and another org’s check', async () => {
    const { org, client, place, outlet, tea } = await restaurant();
    const empty = await client.check.open({ outletId: outlet.id });

    await expect(client.check.bill({ id: empty.id })).rejects.toMatchObject({
      code: 'EMPTY_CHECK',
    });

    const later = await client.reservation.create({
      ...stayOf(place, 3, 4),
      guests: [guest],
      confirm: true,
    });

    const check = await checkWith(client, outlet.id, [tea.id]);

    await expect(
      client.check.chargeToRoom({ id: check.id, reservationId: later.id }),
    ).rejects.toMatchObject({ code: 'NOT_IN_HOUSE' });

    const voided = await client.check.void({ id: empty.id, reason: 'Opened by mistake' });

    expect(voided).toMatchObject({ status: 'voided', voidReason: 'Opened by mistake' });
    await expect(auditOf(org)).resolves.toContainEqual(
      expect.objectContaining({ action: 'pms.check.voided', target_id: empty.id }),
    );
    await expect(clientAs(newOrg()).check.get({ id: check.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      clientAs(org, ['pms.property.view', 'pms.check.view']).check.open({ outletId: outlet.id }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED', data: { permission: 'pms.check.work' } });
  });

  it('changes and removes lines only while the check is open', async () => {
    const { client, outlet, soup, tea } = await restaurant();
    const check = await checkWith(client, outlet.id, [soup.id, tea.id]);
    const { lines } = await client.check.get({ id: check.id });
    const [soupLine, teaLine] = lines;

    await client.check.updateLine({ id: soupLine?.id ?? '', quantity: 3, note: 'No onion' });
    await client.check.removeLine({ id: teaLine?.id ?? '' });

    await expect(client.check.get({ id: check.id })).resolves.toMatchObject({
      total: 45_000_00,
      lines: [{ name: 'Soup', quantity: 3, note: 'No onion' }],
    });

    await client.check.bill({ id: check.id });

    await expect(client.check.removeLine({ id: soupLine?.id ?? '' })).rejects.toMatchObject({
      code: 'WRONG_STATUS',
    });
  });
  it('records whether a check is eaten in, taken away or sent to a room', async () => {
    const { client, place, outlet, reservation } = await restaurant();
    const [table] = await client.outlet.addTables({ outletId: outlet.id, names: ['7'] });
    const atTable = await client.check.open({ outletId: outlet.id, tableId: table?.id ?? '' });

    const toRoom = await client.check.open({
      outletId: outlet.id,
      roomReservationId: reservation.id,
    });

    expect(atTable.orderType).toBe('dine_in');
    expect(toRoom.orderType).toBe('room_service');

    await client.check.update({ id: atTable.id, orderType: 'takeaway' });

    await expect(client.check.get({ id: atTable.id })).resolves.toMatchObject({
      orderType: 'takeaway',
    });
    await expect(
      client.check.update({ id: toRoom.id, orderType: 'dine_in' }),
    ).rejects.toMatchObject({ code: 'ROOM_SERVICE_ORDER' });

    const { items } = await client.check.list({
      propertyId: place.property.id,
      outletId: outlet.id,
    });

    expect(items.map(({ id, orderType }) => ({ id, orderType }))).toEqual(
      expect.arrayContaining([
        { id: atTable.id, orderType: 'takeaway' },
        { id: toRoom.id, orderType: 'room_service' },
      ]),
    );
  });
});
