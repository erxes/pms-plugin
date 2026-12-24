import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { inOrder } from '#/lib/sequence.ts';
import { restaurant } from '#/modules/reports/__tests__/restaurantSetup.ts';
import { clientAs, daysFromNow, NIGHT, newOrg } from '#/test/helpers.ts';
import { nightHotel, unpostedNight } from './fixtures.ts';

const yesterday = daysFromNow(-1);

describe('room charges of the audited night', () => {
  it('lists each occupied room with its charge, and posts a missing night once', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { place, propertyId, reservation } = await unpostedNight(client, org);

    await expect(client.day.nights({ propertyId, day: yesterday })).resolves.toEqual([
      {
        reservationId: reservation.id,
        number: reservation.number,
        guest: 'Bat Bold',
        room: place.rooms[0]?.number,
        rate: NIGHT,
        posted: null,
        status: 'missing',
      },
    ]);

    const posted = await client.day.postNight({ reservationId: reservation.id, day: yesterday });

    expect(posted).toEqual([
      expect.objectContaining({
        kind: 'room',
        serviceDate: yesterday,
        amount: NIGHT,
        sourceType: 'room_night',
        sourceId: `${reservation.id}:${yesterday}`,
      }),
    ]);
    await expect(
      client.day.postNight({ reservationId: reservation.id, day: yesterday }),
    ).resolves.toEqual([]);
    await expect(client.day.nights({ propertyId, day: yesterday })).resolves.toMatchObject([
      { reservationId: reservation.id, rate: NIGHT, posted: NIGHT, status: 'posted' },
    ]);

    const audit = await client.day.audit({ propertyId });

    expect(audit.checks.find((check) => check.kind === 'missing_postings')?.count).toBe(0);
    expect(audit.reconciliation.rooms).toEqual({ nights: 1, expected: NIGHT, posted: NIGHT });
    expect(audit.figures).toMatchObject({
      rooms: 1,
      sold: 1,
      roomRevenue: NIGHT,
      occupancy: 100,
      adr: NIGHT,
      revPar: NIGHT,
      restaurant: 0,
    });
  });

  it('marks a night charged at another amount, and posts nothing over it', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { propertyId, reservation, folioId } = await unpostedNight(client, org);

    await client.folio.addCharge({
      folioId,
      kind: 'room',
      description: 'Room',
      unitPrice: NIGHT / 2,
      serviceDate: yesterday,
    });

    await expect(client.day.nights({ propertyId, day: yesterday })).resolves.toMatchObject([
      { rate: NIGHT, posted: NIGHT / 2, status: 'differs' },
    ]);
    await expect(
      client.day.postNight({ reservationId: reservation.id, day: yesterday }),
    ).resolves.toEqual([]);
  });

  it('refuses a night outside the stay, a closed day and a member who may not charge', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const { propertyId, reservation } = await unpostedNight(client, org);

    await expect(
      client.day.postNight({ reservationId: reservation.id, day: daysFromNow(-3) }),
    ).rejects.toMatchObject({ code: 'NO_RATE' });
    await expect(
      clientAs(org, ['pms.property.view', 'pms.day.close']).day.postNight({
        reservationId: reservation.id,
        day: yesterday,
      }),
    ).rejects.toMatchObject({ code: 'NOT_ALLOWED' });

    await client.day.postNight({ reservationId: reservation.id, day: yesterday });

    const { exceptions } = await client.day.audit({ propertyId });

    await client.day.close({
      propertyId,
      day: yesterday,
      acknowledged: exceptions.map((exception) => exception.kind),
    });

    await expect(
      client.day.postNight({ reservationId: reservation.id, day: yesterday }),
    ).rejects.toMatchObject({ code: 'DAY_CLOSED' });
  });
});

describe('restaurant checks left open', () => {
  it('warns of checks opened before the day ended, until they are voided', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const propertyId = (await nightHotel(client)).property.id;
    const outlet = await client.outlet.create({ propertyId, name: 'Restaurant' });
    const tea = await client.outlet.addItem({ outletId: outlet.id, name: 'Tea', price: 3_000_00 });
    const stale = await client.check.open({ outletId: outlet.id, covers: 1 });

    await client.check.addLine({ checkId: stale.id, itemId: tea.id });
    await client.check.open({ outletId: outlet.id, covers: 1 });
    await withOrg(org, (tx) =>
      tx.execute(sql`
        update pms_checks set created_at = now() - interval '3 days' where id = ${stale.id}`),
    );

    const audit = await client.day.audit({ propertyId, day: yesterday });
    const open = audit.checks.find((check) => check.kind === 'open_checks');

    expect(open).toMatchObject({
      blocks: false,
      count: 1,
      items: [{ record: 'check', id: stale.id, label: stale.number, guest: null, room: null }],
    });
    expect(Date.now() - Date.parse(open?.items[0]?.since ?? '')).toBeGreaterThan(71 * 3600_000);
    expect(audit.exceptions).toContainEqual({ kind: 'open_checks', count: 1, amount: null });

    await client.check.void({ id: stale.id, reason: 'Left open' });

    const after = await client.day.audit({ propertyId, day: yesterday });

    expect(after.checks.find((check) => check.kind === 'open_checks')?.count).toBe(0);
  });
});

describe("the day's restaurant sales", () => {
  it('adds the checks closed that day to the figures', async () => {
    const org = newOrg();
    const client = clientAs(org);
    const propertyId = (await nightHotel(client)).property.id;
    const outlet = await client.outlet.create({ propertyId, name: 'Restaurant' });
    const tea = await client.outlet.addItem({ outletId: outlet.id, name: 'Tea', price: 3_000_00 });
    const check = await client.check.open({ outletId: outlet.id, covers: 1 });

    await client.check.addLine({ checkId: check.id, itemId: tea.id });
    await client.check.pay({
      id: check.id,
      payments: [{ method: 'cash', amount: 3_000_00 }],
      idempotencyKey: 'day-sales',
    });
    await withOrg(org, (tx) =>
      tx.execute(sql`
        update pms_checks set created_at = created_at - interval '1 day',
          closed_at = closed_at - interval '1 day'
        where id = ${check.id}`),
    );

    const audit = await client.day.audit({ propertyId, day: yesterday });

    expect(audit.reconciliation.restaurant).toMatchObject({ checks: 1, billed: 3_000_00 });
    expect(audit.figures.restaurant).toBe(3_000_00);
  });
});

describe('a restaurant check split onto other folios', () => {
  it('is paid once each folio is, as the restaurant report counts it', async () => {
    const { org, client, propertyId, kitchen, soup, tea, bar, reservation } = await restaurant();

    await client.settings.update({ propertyId, dayClosesAt: '00:00' });

    const dinner = await client.check.open({ outletId: kitchen.id });
    const drink = await client.check.open({ outletId: bar.id });

    await client.check.addLine({ checkId: dinner.id, itemId: soup.id });
    await client.check.addLine({ checkId: drink.id, itemId: tea.id });

    const own = (await client.check.bill({ id: dinner.id })).folioId ?? '';
    const other = (await client.check.bill({ id: drink.id })).folioId ?? '';
    const room = (await client.reservation.get({ id: reservation.id })).folio.id;

    await inOrder([other, room], async (toFolioId) => {
      const [soupCharge] = (await client.folio.get({ id: own })).items;

      await client.folio.transfer({
        itemId: soupCharge?.id ?? '',
        toFolioId,
        amount: 3_000_00,
        expectedAmount: soupCharge?.amount,
      });
    });
    await client.payment.record({ folioId: own, method: 'cash', amount: 4_000_00 });
    await withOrg(org, (tx) =>
      tx.execute(sql`
        update pms_checks set created_at = created_at - interval '1 day',
          closed_at = closed_at - interval '1 day'
        where property_id = ${propertyId}`),
    );

    const unpaid = async () => {
      const audit = await client.day.audit({ propertyId, day: yesterday });

      return {
        ...audit.reconciliation.restaurant,
        gap: audit.exceptions.find(({ kind }) => kind === 'restaurant_unpaid')?.amount,
      };
    };

    await expect(unpaid()).resolves.toEqual({
      checks: 2,
      toRooms: 3_000_00,
      billed: 9_000_00,
      paid: 4_000_00,
      gap: -5_000_00,
    });

    await client.payment.record({ folioId: other, method: 'card', amount: 5_000_00 });

    const paid = await unpaid();
    const report = await client.report.restaurant({ propertyId, from: yesterday, to: yesterday });

    expect(paid).toMatchObject({ billed: 9_000_00, paid: 9_000_00, gap: undefined });
    expect(report.payments.reduce((sum, { amount }) => sum + amount, 0)).toBe(paid.paid);
  });
});
