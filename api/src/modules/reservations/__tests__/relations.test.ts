import { sql } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import {
  CHANNELS,
  RESERVATION_STATUSES,
  reservationGuests,
  reservations,
} from '#/db/schema/reservations.ts';
import { RELATIONS } from '#/relations.ts';
import { addCustomer } from '#/test/fake-core.ts';
import { clientAs, daysFromNow, guest, hotel, newOrg, stayOf } from '#/test/helpers.ts';

// Core's customer filter reads these views (the manifest's `relations`) and refuses one whose
// columns don't hold what the manifest says, as Postgres type categories: N, D, S, B.
const CATEGORY = {
  number: 'N',
  date: 'D',
  text: 'S',
  select: 'S',
  boolean: 'B',
  product: 'S',
} as const;

const columnsOf = async (orgId: string, view: string) =>
  withOrg(orgId, async (tx) => {
    const { rows } = await tx.execute<{ name: string; category: string; granted: boolean }>(sql`
      select a.attname as name, t.typcategory as category,
        has_table_privilege('erxes_core_reader', c.oid, 'SELECT') as granted
      from pg_class c
      join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      join pg_type t on t.oid = a.atttypid
      where c.relname = ${view} and c.relkind = 'v'`);

    return rows;
  });

const rowsOf = async (orgId: string, view: string) =>
  withOrg(orgId, async (tx) => {
    const { rows } = await tx.execute(sql`select * from ${sql.identifier(view)} order by 1, 2`);

    return rows;
  });

const byText = (a: unknown, b: unknown) => String(a).localeCompare(String(b));

/**
 * An agent booked three nights through the API for Bat; then a reservation of every status and
 * channel by the agent with Bat as its guest, and a walk-in with no customer.
 */
const seed = async (orgId: string) => {
  const client = clientAs(orgId);
  const place = await hotel(client);
  const agent = addCustomer(orgId, { firstName: 'Tour', lastName: 'Agent' });

  const booked = await client.reservation.create({
    ...stayOf(place, 3, 6),
    adults: 2,
    guests: [guest],
    customerId: agent.id,
  });

  const { guests } = await client.reservation.get({ id: booked.id });
  const bat = guests[0]?.customerId ?? '';

  await withOrg(orgId, async (tx) => {
    const base = {
      orgId,
      propertyId: place.property.id,
      roomTypeId: place.roomType.id,
      ratePlanId: place.plan.id,
      checkIn: daysFromNow(10),
      checkOut: daysFromNow(12),
      currency: 'MNT',
      price: booked.price,
      totalAmount: 200_000,
      createdBy: 'user',
    };

    const made = await tx
      .insert(reservations)
      .values([
        ...RESERVATION_STATUSES.map((status, i) => ({
          ...base,
          number: `S-${i}`,
          customerId: agent.id,
          status,
          channel: CHANNELS[i % CHANNELS.length] ?? 'direct',
        })),
        ...CHANNELS.map((channel, i) => ({
          ...base,
          number: `C-${i}`,
          customerId: agent.id,
          channel,
        })),
        { ...base, number: 'WALK-IN', contactName: 'Walk-in' },
      ])
      .returning({ id: reservations.id });

    await tx
      .insert(reservationGuests)
      .values(
        made.map((reservation) => ({ orgId, reservationId: reservation.id, customerId: bat })),
      );
  });

  return { agent, bat, made: RESERVATION_STATUSES.length + CHANNELS.length };
};

describe('customer relations: the views core’s customer filter reads', () => {
  it('has record_id and each field as the manifest types it, granted to core', async () => {
    const orgId = newOrg();
    const found: Record<string, Record<string, string | boolean | undefined>> = {};
    const wanted: Record<string, Record<string, string | boolean>> = {};

    for (const relation of RELATIONS) {
      const columns = new Map(
        (await columnsOf(orgId, relation.view)).map((column) => [column.name, column]),
      );

      const keys = ['record_id', ...relation.fields.map((field) => field.key)];

      found[relation.view] = {
        granted: columns.get('record_id')?.granted,
        ...Object.fromEntries(keys.map((key) => [key, columns.get(key)?.category])),
      };
      wanted[relation.view] = {
        granted: true,
        record_id: 'S',
        ...Object.fromEntries(relation.fields.map((field) => [field.key, CATEGORY[field.type]])),
      };
    }

    expect(found).toEqual(wanted);
  });

  it('reads every status as one of the filter’s choices', async () => {
    const orgId = newOrg();
    const seen: Record<string, unknown[]> = {};
    const options: Record<string, string[]> = {};

    await seed(orgId);

    for (const relation of RELATIONS) {
      const rows = await rowsOf(orgId, relation.view);

      for (const field of relation.fields) {
        if (field.type !== 'select') continue;

        const name = `${relation.view}.${field.key}`;

        seen[name] = [...new Set(rows.map((row) => row[field.key]))].toSorted(byText);
        options[name] = [...field.options].toSorted(byText);
      }
    }

    expect(seen).toEqual(options);
  });

  it('keeps to linked customers’ records in the organisation core filters', async () => {
    const orgId = newOrg();
    const other = newOrg();
    const { agent, bat, made } = await seed(orgId);

    await seed(other);

    const booked = await rowsOf(orgId, 'pms_customer_reservations');

    // The walk-in has no customer; the other organisation's reservations stay there.
    expect(booked).toHaveLength(made + 1);
    expect(new Set(booked.map((row) => row.org_id))).toEqual(new Set([orgId]));
    expect(new Set(booked.map((row) => row.record_id))).toEqual(new Set([agent.id]));
    expect(booked.find((row) => row.nights === 3)).toMatchObject({
      property: 'Test Hotel',
      room_type_name: 'Standard',
      currency: 'MNT',
    });

    // Bat is the guest of each: the walk-in's too, though nobody booked it.
    const stays = await rowsOf(orgId, 'pms_customer_stays');

    expect(stays).toHaveLength(made + 2);
    expect(new Set(stays.map((row) => row.record_id))).toEqual(new Set([bat]));
  });
});
