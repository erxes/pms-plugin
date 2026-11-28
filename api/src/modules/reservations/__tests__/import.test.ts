import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addDays } from '#/lib/dates.ts';
import { ALL, type Client, clientAs, guest, hotel, newOrg } from '#/test/helpers.ts';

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

const folioOf = async (client: Client, propertyId: string, reservationId: string) => {
  const { items } = await client.folio.list({ propertyId });
  const listed = items.find((folio) => folio.reservationId === reservationId);

  return client.folio.get({ id: listed?.id ?? '' });
};

describe('importing reservations', () => {
  it('writes a past stay with its charges and payments, settled and closed, once', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);

    const imported = await client.reservation.import(pastStay(place));
    const again = await client.reservation.import(pastStay(place));

    expect(imported).toMatchObject({
      status: 'checked_out',
      externalReference: 'deal-1',
      totalAmount: 1_200_000,
    });
    expect(again.id).toBe(imported.id);
    expect(imported.price.nights.map((night) => night.price)).toEqual([600_000, 600_000]);

    const folio = await folioOf(client, place.property.id, imported.id);

    expect(folio).toMatchObject({
      status: 'closed',
      totals: { charges: 1_200_000, paid: 1_200_000, balance: 0 },
    });
  });

  it('holds the room of an imported future booking', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);

    const future = {
      ...pastStay(place, 'deal-2'),
      checkIn: addDays(today, 10),
      checkOut: addDays(today, 12),
      status: 'confirmed' as const,
      checkedInAt: null,
      checkedOutAt: null,
      charges: [],
    };

    await client.reservation.import(future);

    await expect(
      client.reservation.import({ ...future, externalReference: 'deal-3' }),
    ).rejects.toMatchObject({ code: 'NO_AVAILABILITY' });
  });

  it('refuses a past stay without its room', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    await expect(
      client.reservation.import({ ...pastStay(place), roomId: null }),
    ).rejects.toMatchObject({ code: 'ROOM_REQUIRED' });
  });

  it('is not seen by another organisation', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    await client.reservation.import(pastStay(place));

    await expect(clientAs(newOrg()).reservation.list({})).resolves.toMatchObject({ items: [] });
  });

  it('needs the import permission', async () => {
    const org = newOrg();
    const place = await hotel(clientAs(org), 1);

    const clerk = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.reservationImport),
    );

    await expect(clerk.reservation.import(pastStay(place))).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: PERMISSIONS.reservationImport },
    });
  });
});
