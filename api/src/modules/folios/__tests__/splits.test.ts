import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { ALL, type Client, clientAs, guest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

/** A confirmed booking whose room nights the company pays, through a split folio opened before arrival. */
const companyPaysRoom = async (client: Client) => {
  const place = await hotel(client, 1);

  const reservation = await client.reservation.create({
    ...stayOf(place, 0, 1),
    roomId: place.rooms[0]?.id,
    guests: [guest],
    confirm: true,
  });

  const guestFolio = (await client.reservation.get({ id: reservation.id })).folio;

  const company = await client.folio.openSplit({
    id: guestFolio.id,
    name: 'Company',
    routes: ['room'],
  });

  const stay = await client.stay.checkIn({ reservationId: reservation.id });

  return { reservation, stay, guestFolio, company };
};

describe('split folios', () => {
  it('routes room nights to the company folio and other charges to the guest', async () => {
    const client = clientAs(newOrg());
    const { reservation, guestFolio, company } = await companyPaysRoom(client);

    await client.folio.addCharge({
      folioId: guestFolio.id,
      kind: 'fee',
      description: 'Dinner',
      unitPrice: 40_000,
    });

    await expect(client.folio.get({ id: company.id })).resolves.toMatchObject({
      name: 'Company',
      routes: ['room'],
      items: [{ kind: 'room', amount: NIGHT }],
      totals: { balance: NIGHT },
    });
    await expect(client.folio.get({ id: guestFolio.id })).resolves.toMatchObject({
      items: [{ description: 'Dinner', amount: 40_000 }],
      totals: { balance: 40_000 },
      stayFolios: [{ id: guestFolio.id }, { id: company.id }],
    });
    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      folio: { id: guestFolio.id },
      folios: [{ id: guestFolio.id }, { id: company.id }],
    });
  });

  it('moves a charge, or part of one, and the balances with it', async () => {
    const client = clientAs(newOrg());
    const { guestFolio, company } = await companyPaysRoom(client);

    const dinner = await client.folio.addCharge({
      folioId: guestFolio.id,
      kind: 'fee',
      description: 'Dinner',
      unitPrice: 40_000,
    });

    const move = {
      itemId: dinner.id,
      toFolioId: company.id,
      amount: 15_000,
      expectedAmount: 40000,
    };

    const part = await client.folio.transfer(move);
    expect(part.quantity).toBe(0.375);
    await expect(client.folio.transfer(move)).rejects.toMatchObject({ code: 'NOT_MOVABLE' });

    await expect(client.folio.get({ id: guestFolio.id })).resolves.toMatchObject({
      items: [{ description: 'Dinner', amount: 25_000, quantity: 0.625 }],
      totals: { balance: 25_000 },
    });

    const moved = await client.folio.get({ id: company.id });

    expect(moved.totals.balance).toBe(NIGHT + 15_000);
    expect(moved.items).toEqual(
      expect.arrayContaining([expect.objectContaining({ description: 'Dinner', amount: 15_000 })]),
    );

    await client.folio.transfer({ itemId: dinner.id, toFolioId: company.id });

    await expect(client.folio.get({ id: guestFolio.id })).resolves.toMatchObject({
      items: [],
      totals: { balance: 0 },
    });
    await expect(client.folio.get({ id: company.id })).resolves.toMatchObject({
      totals: { balance: NIGHT + 40_000 },
    });
  });

  it('refuses check-out while any folio of the stay owes', async () => {
    const client = clientAs(newOrg());
    const { stay, guestFolio, company } = await companyPaysRoom(client);

    await client.folio.addCharge({
      folioId: guestFolio.id,
      kind: 'fee',
      description: 'Dinner',
      unitPrice: 40_000,
    });
    await client.payment.record({ folioId: guestFolio.id, method: 'cash', amount: 40_000 });

    await expect(client.stay.checkOut({ id: stay.id })).rejects.toMatchObject({
      code: 'BALANCE_DUE',
      data: { balance: NIGHT, folioId: company.id },
    });

    await client.payment.record({ folioId: company.id, method: 'cash', amount: NIGHT });

    await expect(client.stay.checkOut({ id: stay.id })).resolves.toMatchObject({
      status: 'checked_out',
    });
    await expect(client.folio.get({ id: company.id })).resolves.toMatchObject({ status: 'closed' });
    await expect(client.folio.get({ id: guestFolio.id })).resolves.toMatchObject({
      status: 'closed',
    });
  });

  it('gives a route to one folio of the stay at a time', async () => {
    const client = clientAs(newOrg());
    const { guestFolio, company } = await companyPaysRoom(client);

    const extras = await client.folio.openSplit({
      id: guestFolio.id,
      name: 'Agency',
      routes: ['room', 'extra'],
    });

    await expect(client.folio.get({ id: company.id })).resolves.toMatchObject({ routes: [] });

    await client.folio.addCharge({
      folioId: guestFolio.id,
      kind: 'fee',
      description: 'Minibar',
      unitPrice: 9000,
    });

    await expect(client.folio.get({ id: extras.id })).resolves.toMatchObject({
      items: [{ description: 'Minibar', amount: 9000 }],
    });
    await expect(
      client.folio.updateSplit({ id: guestFolio.id, name: 'Main' }),
    ).rejects.toMatchObject({ code: 'NOT_SPLITTABLE' });
  });

  it('shows another organization nothing', async () => {
    const client = clientAs(newOrg());
    const { guestFolio, company } = await companyPaysRoom(client);
    const other = clientAs(newOrg());

    await expect(
      other.folio.openSplit({ id: guestFolio.id, name: 'Company' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(other.folio.get({ id: company.id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(
      other.folio.updateSplit({ id: company.id, routes: ['extra'] }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('needs permission to adjust folios', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { guestFolio, company } = await companyPaysRoom(client);

    const viewer = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.folioAdjust),
    );

    const refused = { code: 'NOT_ALLOWED', data: { permission: PERMISSIONS.folioAdjust } };

    await expect(
      viewer.folio.openSplit({ id: guestFolio.id, name: 'Company' }),
    ).rejects.toMatchObject(refused);
    await expect(viewer.folio.updateSplit({ id: company.id, routes: [] })).rejects.toMatchObject(
      refused,
    );

    const night = (await client.folio.get({ id: company.id })).items[0];

    await expect(
      viewer.folio.transfer({ itemId: night?.id ?? '', toFolioId: guestFolio.id }),
    ).rejects.toMatchObject(refused);
  });
});

it('serializes simultaneous route claims on different folios of one reservation', async () => {
  const client = clientAs(newOrg());
  const { guestFolio, company } = await companyPaysRoom(client);
  const other = await client.folio.openSplit({ id: guestFolio.id, name: 'Other' });
  await Promise.all(
    [company, other].map(({ id }) => client.folio.updateSplit({ id, routes: ['extra'] })),
  );
  const bills = await Promise.all([company, other].map(({ id }) => client.folio.get({ id })));
  expect(bills.filter((bill) => bill.routes.includes('extra'))).toHaveLength(1);
});
