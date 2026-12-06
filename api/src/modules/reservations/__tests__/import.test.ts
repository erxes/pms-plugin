import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addDays } from '#/lib/dates.ts';
import { coreCustomers } from '#/test/fake-core.ts';
import { timelineEntries } from '#/test/fake-team.ts';
import { ALL, type Client, clientAs, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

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

  it('asks core for the guests only once, however often it runs', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 1);
    const nameOnly = { firstName: 'Зочин', lastName: '', email: '', phone: '' };

    await client.reservation.import({ ...pastStay(place), guests: [nameOnly] });
    const before = coreCustomers(org).length;

    await client.reservation.import({ ...pastStay(place), guests: [nameOnly] });

    expect(coreCustomers(org)).toHaveLength(before);
  });

  it('never returns a desk reservation that has the same reference', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 2);

    const desk = await client.reservation.create({
      ...stayOf(place, 40, 42),
      guests: [guest],
      externalReference: 'deal-1',
    });

    const imported = await client.reservation.import(pastStay(place));

    expect(imported.id).not.toBe(desk.id);
    expect(imported.status).toBe('checked_out');
  });

  it('voids the nights an imported in-house guest does not stay', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const nights = [-1, 0, 1, 2].map((day) => addDays(today, day));

    const imported = await client.reservation.import({
      ...pastStay(place, 'deal-in'),
      checkIn: addDays(today, -1),
      checkOut: addDays(today, 3),
      status: 'checked_in',
      totalAmount: 1_600_000,
      checkedInAt: `${addDays(today, -1)}T14:00:00Z`,
      checkedOutAt: null,
      charges: nights.map((serviceDate) => ({
        description: 'Room night',
        serviceDate,
        unitPrice: 400_000,
        amount: 400_000,
      })),
      payments: [],
    });

    const { stay } = await client.reservation.get({ id: imported.id });

    await client.stay.checkOut({ id: stay?.id ?? '', leaveBalance: true });

    const folio = await folioOf(client, place.property.id, imported.id);
    const rooms = folio.items.filter((item) => item.kind === 'room' && !item.voidedAt);

    const after = await client.reservation.get({ id: imported.id });

    expect(after.checkOut < imported.checkOut).toBe(true);
    expect(rooms.map((item) => item.serviceDate)).toEqual(
      nights.filter((night) => night < after.checkOut),
    );
  });

  it('keeps the room of an imported unconfirmed booking until it starts', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);

    const pending = {
      ...pastStay(place, 'deal-p'),
      checkIn: addDays(today, 10),
      checkOut: addDays(today, 12),
      status: 'pending' as const,
      confirmedAt: null,
      checkedInAt: null,
      checkedOutAt: null,
      charges: [],
      payments: [],
    };

    const held = await client.reservation.import(pending);

    expect(held.heldUntil).toBeInstanceOf(Date);
    await expect(
      client.reservation.import({ ...pending, externalReference: 'deal-q' }),
    ).rejects.toMatchObject({ code: 'NO_AVAILABILITY' });
  });

  it('refuses two payments with one id', async () => {
    const client = clientAs(newOrg());
    const place = await hotel(client, 1);
    const stay = pastStay(place);

    await expect(
      client.reservation.import({ ...stay, payments: [...stay.payments, ...stay.payments] }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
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

    await expect(
      clientAs(newOrg()).reservation.list({ propertyId: place.property.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'property' } });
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

describe("importing a reservation's history", () => {
  const history = [
    {
      key: 'log-1',
      type: 'created' as const,
      summary: 'захиалга үүсгэсэн',
      occurredAt: `${addDays(today, -40)}T09:45:00Z`,
      actorUserId: 'user-web',
    },
    {
      key: 'log-2',
      type: 'cancelled' as const,
      summary: 'Web: Баталгаажаагүй → Цуцлагдсан',
      occurredAt: `${addDays(today, -40)}T09:46:00Z`,
    },
  ];

  it('puts each line on the timeline at its old time, once', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const reservation = await client.reservation.import(pastStay(await hotel(client, 1)));

    const first = await client.reservation.importHistory({ id: reservation.id, entries: history });
    const again = await client.reservation.importHistory({ id: reservation.id, entries: history });

    expect(first).toEqual({ added: 2, skipped: 0 });
    expect(again).toEqual({ added: 0, skipped: 2 });
    expect(timelineEntries(org)).toEqual([
      expect.objectContaining({
        targetType: 'pms.reservation',
        targetId: reservation.id,
        type: 'pms.reservation.created',
        summary: 'захиалга үүсгэсэн',
        occurredAt: new Date(history[0]?.occurredAt ?? '').toISOString(),
        actorUserId: 'user-web',
      }),
      expect.objectContaining({ type: 'pms.reservation.cancelled', actorUserId: undefined }),
    ]);
  });

  it('refuses a reservation that is not there', async () => {
    const client = clientAs(newOrg());

    await expect(
      client.reservation.importHistory({ id: crypto.randomUUID(), entries: history }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('needs the import permission', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const reservation = await client.reservation.import(pastStay(await hotel(client, 1)));

    const clerk = clientAs(
      org,
      ALL.filter((action) => action !== PERMISSIONS.reservationImport),
    );

    await expect(
      clerk.reservation.importHistory({ id: reservation.id, entries: history }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });
    expect(timelineEntries(org)).toEqual([]);
  });
});
