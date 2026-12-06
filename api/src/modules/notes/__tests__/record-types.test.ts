import { describe, expect, it } from 'vite-plus/test';
import { PERMISSIONS } from '#/core.ts';
import { addProduct } from '#/test/fake-core.ts';
import { inHouse } from '#/test/folio.ts';
import { ALL, clientAs, type Client, daysFromNow, hotel, newOrg } from '#/test/helpers.ts';

type Subject = Parameters<Client['note']['forRecord']>[0]['subject'];

const P = PERMISSIONS;

/** A hotel with a guest in house in its first room, and the records most cases hang on. */
const world = async () => {
  const org = newOrg();
  const client = clientAs(org);
  const place = await hotel(client, 2);
  const folio = await inHouse(client, place);
  const propertyId = place.property.id;
  const outlet = await client.outlet.create({ propertyId, name: 'Restaurant' });

  return {
    org,
    client,
    place,
    propertyId,
    outlet,
    reservationId: folio.reservationId ?? '',
    spareRoomId: place.rooms[1]?.id ?? '',
  };
};

type World = Awaited<ReturnType<typeof world>>;

interface Case {
  type: Subject['type'];
  /** The permissions that let a member write its notes; a refusal names the first. */
  write: string[];
  /** The record whose notes its panel shows too, when the registry names one. */
  parent?: (at: World) => Subject;
  /** Makes one record of the type; its id. */
  seed: (at: World) => Promise<string>;
}

const theReservation = (at: World): Subject => ({ type: 'reservation', id: at.reservationId });

const serviceOf = async (at: World) => {
  const product = await addProduct(at.org, { name: 'Massage', price: 50_000 });

  return at.client.service.create({ propertyId: at.propertyId, productId: product.id });
};

const CASES: Case[] = [
  {
    type: 'check',
    write: [P.checkWork],
    parent: theReservation,
    seed: async (at) => {
      const soup = await at.client.outlet.addItem({
        outletId: at.outlet.id,
        name: 'Soup',
        price: 10_000,
      });

      const check = await at.client.check.open({ outletId: at.outlet.id });

      await at.client.check.addLine({ checkId: check.id, itemId: soup.id, quantity: 1 });
      await at.client.check.chargeToRoom({ id: check.id, reservationId: at.reservationId });

      return check.id;
    },
  },
  {
    type: 'service_order',
    write: [P.serviceManage, P.serviceWork],
    parent: theReservation,
    seed: async (at) => {
      const service = await serviceOf(at);

      const order = await at.client.serviceOrder.create({
        reservationId: at.reservationId,
        serviceId: service.id,
      });

      return order.id;
    },
  },
  {
    type: 'table_booking',
    write: [P.tableBookingManage],
    parent: theReservation,
    seed: async (at) => {
      const [table] = await at.client.outlet.addTables({ outletId: at.outlet.id, names: ['1'] });

      const booking = await at.client.tableBooking.create({
        guestName: 'Bat',
        guestPhone: '99112233',
        partySize: 2,
        hallId: table?.hallId ?? '',
        tableIds: [table?.id ?? ''],
        startsAt: new Date(Date.UTC(2030, 0, 15, 18)),
        endsAt: new Date(Date.UTC(2030, 0, 15, 20)),
        reservationId: at.reservationId,
      });

      return booking.id;
    },
  },
  {
    type: 'maintenance_order',
    write: [P.maintenanceManage, P.maintenanceWork],
    parent: (at) => ({ type: 'room', id: at.spareRoomId }),
    seed: async (at) => {
      const order = await at.client.maintenance.create({
        propertyId: at.propertyId,
        roomId: at.spareRoomId,
        description: 'Replace the boiler',
        plannedStart: daysFromNow(10),
        plannedEnd: daysFromNow(11),
        outOfOrder: false,
      });

      return order.id;
    },
  },
  {
    type: 'room',
    write: [P.roomManage],
    seed: async (at) => at.spareRoomId,
  },
  {
    type: 'room_type',
    write: [P.propertyManage],
    seed: async (at) => at.place.roomType.id,
  },
  {
    type: 'rate_plan',
    write: [P.rateManage],
    seed: async (at) => at.place.plan.id,
  },
  {
    type: 'rate_restriction',
    write: [P.rateManage],
    seed: async (at) => {
      const restriction = await at.client.restriction.create({
        propertyId: at.propertyId,
        dateFrom: daysFromNow(10),
        dateTo: daysFromNow(12),
        minStay: 2,
      });

      return restriction.id;
    },
  },
  {
    type: 'pricing_rule',
    write: [P.rateManage],
    seed: async (at) => {
      const rule = await at.client.pricingRule.create({
        name: 'Happy hour',
        propertyId: at.propertyId,
        kind: 'restaurant',
        settings: { method: 'percent', value: 10 },
      });

      return rule.id;
    },
  },
  {
    type: 'service',
    write: [P.serviceManage],
    seed: async (at) => (await serviceOf(at)).id,
  },
  {
    type: 'outlet',
    write: [P.outletManage],
    seed: async (at) => at.outlet.id,
  },
  {
    type: 'outlet_hall',
    write: [P.hallManage],
    seed: async (at) => {
      const hall = await at.client.outlet.addHall({ outletId: at.outlet.id, name: 'Terrace' });

      return hall.id;
    },
  },
  {
    type: 'outlet_item',
    write: [P.outletManage],
    seed: async (at) => {
      const item = await at.client.outlet.addItem({
        outletId: at.outlet.id,
        name: 'Tea',
        price: 2_000,
      });

      return item.id;
    },
  },
];

const bodiesOf = async (as: Client, subject: Subject, propertyId: string) =>
  (await as.note.forRecord({ subject, propertyId })).groups.map((group) => ({
    relation: group.relation,
    bodies: group.notes.map((note) => note.body),
  }));

describe.each(CASES)('notes on a $type', ({ type, write, parent, seed }) => {
  it('shows a note on its own record, and the notes of the record it hangs on', async () => {
    const at = await world();
    const subject = { type, id: await seed(at) };

    const related = parent ? [parent(at)] : [];

    await at.client.note.add({ subject, propertyId: at.propertyId, body: 'Check twice' });

    for (const of of related) {
      await at.client.note.add({ propertyId: at.propertyId, subject: of, body: 'Parent note' });
    }

    expect(await bodiesOf(at.client, subject, at.propertyId)).toEqual([
      { relation: 'own', bodies: ['Check twice'] },
      ...related.map((of) => ({ relation: of.type, bodies: ['Parent note'] })),
    ]);
  });

  it('refuses a member without the write permission', async () => {
    const at = await world();
    const subject = { type, id: await seed(at) };

    const limited = clientAs(
      at.org,
      ALL.filter((one) => !write.includes(one)),
      `limited-${at.org}`,
    );

    await expect(
      limited.note.add({ subject, propertyId: at.propertyId, body: 'Mine' }),
    ).rejects.toMatchObject({
      code: 'NOT_ALLOWED',
      data: { permission: write[0] },
    });
  });

  it('lets a member who may edit the record write its notes without the settings right', async () => {
    const at = await world();
    const subject = { type, id: await seed(at) };

    const editor = clientAs(
      at.org,
      ALL.filter((one) => one !== P.settingsManage),
      `editor-${at.org}`,
    );

    await expect(
      editor.note.add({ subject, propertyId: at.propertyId, body: 'Mine' }),
    ).resolves.toMatchObject({
      body: 'Mine',
    });
  });

  it("refuses a note on another organisation's record or an unknown id", async () => {
    const at = await world();
    const subject = { type, id: await seed(at) };
    const other = clientAs(newOrg());

    await expect(
      other.note.add({ subject, propertyId: at.propertyId, body: 'Theirs' }),
    ).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      at.client.note.add({
        propertyId: at.propertyId,
        subject: { type, id: 'missing' },
        body: 'Lost',
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});
