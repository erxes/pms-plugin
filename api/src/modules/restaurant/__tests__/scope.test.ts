import { type AnyProcedure, call } from '@orpc/server';
import { describe, expect, it } from 'vite-plus/test';
import { type Client, router } from '#/router.ts';
import { estate } from '#/test/estate.ts';
import { inHouse, missing } from '#/test/folio.ts';
import { guest, type Hotel, memberAs, stayOf } from '#/test/helpers.ts';

const refused = (propertyId: string) => ({
  defined: true,
  code: 'PROPERTY_ACCESS',
  data: { propertyId },
});

const wrong = (field: string) => ({ code: 'WRONG_PROPERTY', data: { field } });

const badRequest = { code: 'BAD_REQUEST' };

/** An outlet with a hall of two tables, a dish, and a check at the first table with the dish sent. */
const restaurant = async (client: Client, place: Hotel) => {
  const outlet = await client.outlet.create({ propertyId: place.property.id, name: 'Grill' });
  const tables = await client.outlet.addTables({ outletId: outlet.id, names: ['1', '2'] });
  const item = await client.outlet.addItem({ outletId: outlet.id, name: 'Soup', price: 1000 });
  const check = await client.check.open({ outletId: outlet.id, tableId: tables[0]?.id ?? null });
  const line = await client.check.addLine({ checkId: check.id, itemId: item.id });

  await client.check.send({ id: check.id });

  return { outlet, tables, item, check, line, hallId: tables[0]?.hallId ?? '' };
};

const startsAt = new Date(Date.UTC(2030, 0, 15, 12));
const endsAt = new Date(startsAt.getTime() + 60 * 60 * 1000);
const party = { guestName: 'Bat', guestPhone: '99112233', partySize: 2, startsAt, endsAt };

describe('restaurant scoped to a property', () => {
  it('check.chargeToRoom to a Property B reservation is refused', async () => {
    const { owner, a, b } = await estate();
    const here = await restaurant(owner, a);
    const folio = await inHouse(owner, b);

    const booked = await owner.reservation.create({
      ...stayOf(b, 0, 1),
      guests: [guest],
      confirm: true,
    });

    for (const reservationId of [folio?.reservationId ?? '', booked.id]) {
      await expect(
        owner.check.chargeToRoom({ id: here.check.id, reservationId }),
      ).rejects.toMatchObject(missing('reservation'));
      await expect(
        a.staff.check.chargeToRoom({ id: here.check.id, reservationId }),
      ).rejects.toMatchObject(missing('reservation'));
    }

    await expect(owner.check.get({ id: here.check.id })).resolves.toMatchObject({
      status: 'open',
    });
  });

  it('outlet.setActive with a B outlet id is refused', async () => {
    const { owner, a, b } = await estate();
    const there = await restaurant(owner, b);

    await expect(
      owner.outlet.setActive({ propertyId: a.property.id, ids: [there.item.id], active: false }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'outlet_item' } });
    await expect(
      a.staff.outlet.setActive({ propertyId: b.property.id, ids: [there.item.id], active: false }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(owner.outlet.getItem({ id: there.item.id })).resolves.toMatchObject({
      active: true,
    });

    // Ids mixed from A and B: refused as a whole, so neither line goes off sale.
    const here = await restaurant(owner, a);

    await expect(
      owner.outlet.setActive({
        propertyId: a.property.id,
        ids: [here.item.id, there.item.id],
        active: false,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'outlet_item' } });
    await expect(owner.outlet.getItem({ id: there.item.id })).resolves.toMatchObject({
      active: true,
    });
    await expect(owner.outlet.getItem({ id: here.item.id })).resolves.toMatchObject({
      active: true,
    });
  });

  it("a dish is described per property: A's edits and copies leave B's lines alone", async () => {
    const { owner, a, b } = await estate();
    const grill = await owner.outlet.create({ propertyId: a.property.id, name: 'Grill' });
    const bar = await owner.outlet.create({ propertyId: a.property.id, name: 'Bar' });
    const lounge = await owner.outlet.create({ propertyId: b.property.id, name: 'Lounge' });

    const atB = await owner.outlet.addItem({
      outletId: lounge.id,
      name: 'Soup',
      price: 1000,
      description: 'From B',
      prepMinutes: 30,
      dietary: ['spicy'],
    });

    const atA = await owner.outlet.addItem({
      outletId: grill.id,
      productId: atB.productId,
      price: 1200,
    });

    const asB = {
      description: 'From B',
      translations: {},
      prepMinutes: 30,
      dietary: ['spicy'],
    };

    await a.staff.outlet.updateItem({
      id: atA.id,
      description: 'From A',
      translations: { mn: { description: 'А-гийн шөл' } },
      prepMinutes: 10,
      dietary: ['vegetarian'],
    });

    await expect(owner.outlet.getItem({ id: atB.id })).resolves.toMatchObject(asB);

    // A second outlet of A copies A's dish, not B's.
    await expect(
      a.staff.outlet.addItem({ outletId: bar.id, productId: atB.productId, price: 1500 }),
    ).resolves.toMatchObject({
      description: 'From A',
      translations: { mn: { description: 'А-гийн шөл' } },
      prepMinutes: 10,
      dietary: ['vegetarian'],
    });
    await expect(owner.outlet.getItem({ id: atB.id })).resolves.toMatchObject(asB);
  });

  it('kitchen.mark with a B line id is refused', async () => {
    const { owner, a, b } = await estate();
    const here = await restaurant(owner, a);
    const there = await restaurant(owner, b);

    await expect(
      a.staff.kitchen.mark({ outletId: here.outlet.id, lineIds: [there.line.id], status: 'ready' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'check_line' } });
    await expect(
      a.staff.kitchen.mark({
        outletId: there.outlet.id,
        lineIds: [there.line.id],
        status: 'ready',
      }),
    ).rejects.toMatchObject(refused(b.property.id));
    await expect(a.staff.kitchen.tickets({ outletId: there.outlet.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
    await expect(owner.check.get({ id: there.check.id })).resolves.toMatchObject({
      lines: [{ status: 'sent' }],
    });
  });

  it('tableBooking.create with a B table is refused', async () => {
    const { owner, a, b } = await estate();
    const here = await restaurant(owner, a);
    const there = await restaurant(owner, b);

    await expect(
      owner.tableBooking.create({
        ...party,
        hallId: here.hallId,
        tableIds: [there.tables[1]?.id ?? ''],
      }),
    ).rejects.toMatchObject(wrong('tableIds'));
    await expect(
      a.staff.tableBooking.create({ ...party, hallId: there.hallId, tableIds: [] }),
    ).rejects.toMatchObject(refused(b.property.id));

    const booked = await owner.tableBooking.create({
      ...party,
      hallId: here.hallId,
      tableIds: [here.tables[1]?.id ?? ''],
    });

    await expect(
      owner.tableBooking.update({
        id: booked.id,
        hallId: there.hallId,
        tableIds: [there.tables[1]?.id ?? ''],
      }),
    ).rejects.toMatchObject(wrong('hallId'));
    await expect(
      owner.tableBooking.get({ id: booked.id, propertyId: b.property.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'table_booking' } });
    await expect(
      owner.tableBooking.list({ propertyId: b.property.id, from: startsAt, to: endsAt }),
    ).resolves.toEqual([]);
  });

  it('check.summary for A excludes B checks', async () => {
    const { owner, a, b } = await estate();
    const here = await restaurant(owner, a);

    await restaurant(owner, b);

    await expect(owner.check.summary({ propertyId: a.property.id })).resolves.toMatchObject({
      openChecks: 1,
      byOutlet: [],
    });
    await expect(owner.check.list({ propertyId: a.property.id })).resolves.toMatchObject({
      items: [{ id: here.check.id }],
      totalCount: 1,
    });
    await expect(a.staff.check.summary({ propertyId: b.property.id })).rejects.toMatchObject(
      refused(b.property.id),
    );
  });

  it("a member of A reaches none of B's restaurant records", async () => {
    const { owner, a, b } = await estate();
    const there = await restaurant(owner, b);
    const theirs = refused(b.property.id);

    await expect(a.staff.outlet.get({ id: there.outlet.id })).rejects.toMatchObject(theirs);
    await expect(a.staff.outlet.hall({ id: there.hallId })).rejects.toMatchObject(theirs);
    await expect(a.staff.outlet.getItem({ id: there.item.id })).rejects.toMatchObject(theirs);
    await expect(a.staff.outlet.items({ outletId: there.outlet.id })).rejects.toMatchObject(theirs);
    await expect(a.staff.check.get({ id: there.check.id })).rejects.toMatchObject(theirs);
    await expect(
      a.staff.check.addLine({ checkId: there.check.id, itemId: there.item.id }),
    ).rejects.toMatchObject(theirs);
    await expect(
      a.staff.check.updateLine({ id: there.line.id, quantity: 3 }),
    ).rejects.toMatchObject(theirs);
    await expect(a.staff.check.open({ outletId: there.outlet.id })).rejects.toMatchObject(theirs);
    await expect(
      a.staff.outlet.create({ propertyId: b.property.id, name: 'Bar' }),
    ).rejects.toMatchObject(theirs);
    await expect(
      owner.check.get({ id: there.check.id, propertyId: a.property.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'check' } });
    await expect(
      owner.outlet.update({ id: there.outlet.id, propertyId: a.property.id, name: 'Mine' }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', data: { record: 'outlet' } });
  });

  it('every restaurant list needs its property', async () => {
    const { org } = await estate();
    const member = memberAs(org, undefined, `owner-${org}`, 'owner');
    const day = { from: startsAt, to: endsAt };

    const lists: [AnyProcedure, object][] = [
      [router.outlet.list, {}],
      [router.outlet.halls, {}],
      [router.outlet.menu, {}],
      [router.outlet.categoryCounts, {}],
      [router.check.list, {}],
      [router.check.summary, {}],
      [router.tableBooking.list, day],
    ];

    for (const [list, input] of lists) {
      await expect(call(list, input, { context: { member } })).rejects.toMatchObject(badRequest);
    }
  });
});
