import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addDays } from '#/lib/dates.ts';
import { timelineEntries } from '#/test/fake-team.ts';
import { ALL, clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

type Hotel = Awaited<ReturnType<typeof hotel>>;

const today = new Date().toISOString().slice(0, 10);

const pastStay = (place: Hotel, externalReference = 'deal-1') => ({
  externalReference,
  propertyId: place.property.id,
  roomTypeId: place.roomType.id,
  ratePlanId: place.plan.id,
  roomId: place.rooms[0]?.id ?? null,
  checkIn: addDays(today, -30),
  checkOut: addDays(today, -28),
  adults: 2,
  status: 'checked_out' as const,
  totalAmount: 1_200_000,
  createdAt: `${addDays(today, -40)}T09:00:00Z`,
  confirmedAt: `${addDays(today, -39)}T09:00:00Z`,
  checkedInAt: `${addDays(today, -30)}T14:00:00Z`,
  checkedOutAt: `${addDays(today, -28)}T11:00:00Z`,
  guests: [guest],
  charges: [0, 1].map((night) => ({
    description: 'Room night',
    serviceDate: addDays(today, -30 + night),
    unitPrice: 600_000,
    amount: 600_000,
  })),
  payments: [
    {
      method: 'bank_transfer' as const,
      amount: 1_200_000,
      reference: 'golomt',
      paidAt: `${addDays(today, -39)}T10:00:00Z`,
      externalId: 'invoice-1',
    },
  ],
});

describe('undoing an import', () => {
  const history = [
    {
      key: 'log-1',
      type: 'created' as const,
      summary: 'Web: захиалга үүсгэсэн',
      occurredAt: `${addDays(today, -40)}T09:45:00Z`,
    },
    {
      key: 'log-2',
      type: 'cancelled' as const,
      summary: 'Web: Баталгаажаагүй → Цуцлагдсан',
      occurredAt: `${addDays(today, -40)}T09:46:00Z`,
    },
  ];

  it('takes imported history back off the timeline, once', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const reservation = await client.reservation.import(pastStay(await hotel(client, 1)));
    const keys = history.map(({ key }) => key);

    await client.reservation.importHistory({ id: reservation.id, entries: history });

    await expect(client.reservation.removeHistory({ id: reservation.id, keys })).resolves.toEqual({
      removed: 2,
    });
    await expect(client.reservation.removeHistory({ id: reservation.id, keys })).resolves.toEqual({
      removed: 0,
    });
    expect(timelineEntries(org)).toEqual([]);
  });

  it('deletes an imported property with its reservations, stays and folios', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const id = place.property.id;
    const reservation = await client.reservation.import(pastStay(place));

    await expect(
      clientAs(
        org,
        ALL.filter((action) => action !== PERMISSIONS.reservationImport),
      ).property.removeImported({ id }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    await expect(clientAs(newOrg()).property.removeImported({ id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    const preview = await client.property.removeImported({ id, preview: true });

    expect(preview).toMatchObject({ id, reservations: 1 });
    await expect(client.reservation.get({ id: reservation.id })).resolves.toMatchObject({
      id: reservation.id,
    });

    const folios = (await client.folio.list({ propertyId: id })).items;

    expect(folios).toHaveLength(1);

    const removed = await client.property.removeImported({ id });

    expect(removed.productIds).toEqual(preview.productIds);

    expect(removed).toMatchObject({ id, reservations: 1 });
    expect(removed.productIds).toContain(place.roomType.productId);
    await expect(client.property.get({ id })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(client.reservation.get({ id: reservation.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(client.folio.get({ id: folios[0]?.id ?? '' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(client.folio.list({ propertyId: id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });

  it('keeps a property the hotel has booked in', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);
    const id = place.property.id;

    await client.reservation.import(pastStay(place));
    await client.reservation.create({ ...stayOf(place, 3, 5), confirm: true });

    await expect(client.property.removeImported({ id, preview: true })).rejects.toMatchObject({
      code: 'PROPERTY_NOT_IMPORTED',
    });
    await expect(client.property.removeImported({ id })).rejects.toMatchObject({
      code: 'PROPERTY_NOT_IMPORTED',
      data: { reservations: 1, payments: 0, charges: 0, orders: 0 },
    });
    await expect(client.property.get({ id })).resolves.toMatchObject({ id });
  });
});
