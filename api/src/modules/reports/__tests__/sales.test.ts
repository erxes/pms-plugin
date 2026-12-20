import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { manifest } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { clientAs, daysFromNow, guest, hotel, newOrg, NIGHT, stayOf } from '#/test/helpers.ts';

const roleOf = (key: string) =>
  manifest.permissionSets.find((set) => set.key === key)?.permissions ?? [];

type Client = ReturnType<typeof clientAs>;

type Place = Awaited<ReturnType<typeof hotel>>;

const checkedIn = async (client: Client, place: Place, room: number, nights: number) => {
  const reservation = await client.reservation.create({
    ...stayOf(place, 0, nights),
    roomId: place.rooms[room]?.id,
    guests: [guest],
    confirm: true,
  });

  await client.stay.checkIn({ reservationId: reservation.id });

  return {
    id: reservation.id,
    folioId: (await client.reservation.get({ id: reservation.id })).folio.id,
  };
};

describe('sales report', () => {
  it('reports length of stay, returning guests, charges by source and money by method', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const place = await hotel(client, 3);
    const short = await checkedIn(client, place, 0, 1);
    const long = await checkedIn(client, place, 1, 4);
    const before = await client.reservation.create({ ...stayOf(place, 5, 6), confirm: true });

    await withOrg(org, async (tx) => {
      // Both guests are one customer, who stayed once before the period.
      await tx.execute(sql`
        update pms_reservations set customer_id = 'customer-1'
        where id in (${short.id}, ${long.id}, ${before.id})`);
      await tx.execute(sql`
        update pms_reservations
        set check_in = check_in - interval '30 days', check_out = check_out - interval '30 days'
        where id = ${before.id}`);
    });

    const dinner = await client.folio.addCharge({
      folioId: short.folioId,
      description: 'Dinner',
      unitPrice: 40_000,
      sourceType: 'pos',
      sourceId: 'check-1',
    });

    await client.folio.addCharge({
      folioId: short.folioId,
      description: 'Laundry',
      unitPrice: 5_000,
      sourceType: 'laundry',
      sourceId: 'bag-1',
    });
    await withOrg(org, (tx) =>
      tx.execute(
        sql`update pms_folio_items set source_type = 'check_line' where id = ${dinner.id}`,
      ),
    );
    await client.payment.record({ folioId: short.folioId, method: 'cash', amount: 30_000 });
    await client.payment.record({ folioId: long.folioId, method: 'cash', amount: 20_000 });
    await client.payment.record({ folioId: long.folioId, method: 'card', amount: 15_000 });

    const period = { propertyId: place.property.id, from: daysFromNow(0), to: daysFromNow(0) };
    const report = await client.report.sales(period);

    await expect(client.report.summary(period)).resolves.toMatchObject({
      revenue: [
        { source: 'rooms', amount: 2 * NIGHT },
        { source: 'restaurant', amount: 40_000 },
        { source: 'other', amount: 5_000 },
      ],
    });

    expect(report.stays).toEqual({
      arrivals: 2,
      nights: 5,
      averageNights: 2.5,
      returning: 1,
      new: 0,
      walkIns: 0,
    });
    expect(report.payments).toEqual([
      { method: 'cash', payments: 2, amount: 50_000 },
      { method: 'card', payments: 1, amount: 15_000 },
    ]);
    expect(report.roomTypes).toMatchObject([{ rooms: 3, sold: 2, roomRevenue: 2 * NIGHT }]);
  });

  it('counts what each member did', async () => {
    const org = newOrg();
    const desk = clientAs(org, undefined, 'desk-1');
    const place = await hotel(desk, 2);
    const stay = await checkedIn(desk, place, 0, 1);

    await desk.payment.record({ folioId: stay.folioId, method: 'cash', amount: 10_000 });

    const report = await desk.report.staff({
      propertyId: place.property.id,
      from: daysFromNow(0),
      to: daysFromNow(0),
    });

    expect(report.members).toEqual([
      {
        memberId: 'desk-1',
        checkIns: 1,
        checkOuts: 0,
        payments: 1,
        taken: 10_000,
        cleaned: 0,
        repaired: 0,
      },
    ]);
  });

  it('refuses a member without report access and another organisation', async () => {
    const org = newOrg();
    const place = await hotel(clientAs(org), 1);
    const input = { propertyId: place.property.id, from: daysFromNow(0), to: daysFromNow(0) };

    await expect(clientAs(org, roleOf('housekeeper')).report.sales(input)).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await expect(clientAs(org, roleOf('housekeeper')).report.staff(input)).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
    });
    await expect(clientAs(newOrg()).report.sales(input)).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
  });
});
