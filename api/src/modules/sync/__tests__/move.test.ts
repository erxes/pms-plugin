import { sql } from 'drizzle-orm';
import { describe, expect, it, vi } from 'vite-plus/test';
import { pool, withOrg } from '#/db/client.ts';
import {
  addCustomer,
  coreCustomer,
  coreCustomers,
  coreProduct,
  coreProducts,
  editCustomer,
  setCoreDown,
} from '#/test/fake-core.ts';
import { clientAs, hotel, newOrg, stayOf } from '#/test/helpers.ts';

const replica = async (org: string) => {
  vi.resetModules();

  const helpers = await import('#/test/helpers.ts');
  const client = await import('#/db/client.ts');

  return { client: helpers.clientAs(org), pool: client.pool };
};

let running = pool;

const served = async (org: string) => {
  const next = await replica(org);

  const guests = await next.client.guest.list({});

  await next.pool.end();

  return guests;
};

const restarted = async (org: string) => {
  await running.end();

  const next = await replica(org);

  running = next.pool;

  return next.client;
};

describe('guests and room types from before core owned people and products', () => {
  it('are moved once when two copies of the server meet them together', async () => {
    const org = newOrg();
    const place = await hotel(clientAs(org));

    await withOrg(org, async (tx) => {
      await tx.execute(sql`
        insert into pms_guests (id, org_id, first_name, created_by)
        select 'new-' || n, ${org}, 'Guest ' || n, 'someone' from generate_series(1, 6) n
      `);
      await tx.execute(sql`update pms_room_types set product_id = null`);
    });

    const first = await replica(org);
    const second = await replica(org);
    const lists = await Promise.all([first.client.guest.list({}), second.client.guest.list({})]);
    const types = await second.client.roomType.list({ propertyId: place.property.id });

    await first.pool.end();
    await second.pool.end();

    expect(lists.map(({ items }) => items.length)).toEqual([6, 6]);
    expect(coreCustomers(org)).toHaveLength(6);
    expect(coreProducts(org).map((product) => product.id)).toEqual([
      place.roomType.productId,
      types.items[0]?.productId,
    ]);
  });

  it('hand each birth date to the erxes customer once, and erxes keeps a date it already had', async () => {
    const org = newOrg();
    const before = clientAs(org);
    const linked = await before.guest.create({ firstName: 'Bat', phone: '99003344' });

    addCustomer(org, { primaryPhone: '99001122', birthDate: '1970-01-01' });
    await before.guest.create({ firstName: 'Nomin', phone: '99001122' });
    await withOrg(org, async (tx) => {
      await tx.execute(sql`update pms_customers set birth_date = '1985-02-03'`);
      await tx.execute(sql`
        insert into pms_guests (id, org_id, first_name, phone, birth_date, created_by)
        values ('born-1', ${org}, 'Saraa', '99110000', '1990-05-01', 'someone')
      `);
    });
    await served(org);

    expect(
      Object.fromEntries(
        coreCustomers(org).map((customer) => [customer.primaryPhone, customer.birthDate]),
      ),
    ).toEqual({ 99001122: '1970-01-01', 99003344: '1985-02-03', 99110000: '1990-05-01' });

    editCustomer(org, linked.customerId, { birthDate: null });
    await served(org);

    expect(coreCustomer(org, linked.customerId)).toMatchObject({ birthDate: null });
  });

  it('keep the organisation served while a birth date cannot be copied, and copy it once erxes answers', async () => {
    const org = newOrg();
    const saved = await clientAs(org).guest.create({ firstName: 'Bat', phone: '99005566' });

    await withOrg(org, (tx) => tx.execute(sql`update pms_customers set birth_date = '1985-02-03'`));
    setCoreDown(org, true);

    await expect(served(org)).resolves.toMatchObject({
      items: [{ customerId: saved.customerId }],
    });

    setCoreDown(org, false);
    await served(org);

    expect(coreCustomer(org, saved.customerId)).toMatchObject({ birthDate: '1985-02-03' });
  });

  it('become erxes customers and products the first time the organisation is served', async () => {
    const org = newOrg();
    const before = clientAs(org);
    const place = await hotel(before);
    const reservation = await before.reservation.create(stayOf(place, 3, 4));
    const walkIn = await before.reservation.create(stayOf(place, 6, 7));

    await withOrg(org, async (tx) => {
      await tx.execute(sql`
        insert into pms_guests (id, org_id, first_name, last_name, phone, document_number, created_by)
        values ('old-1', ${org}, 'Bat', 'Bold', '99110000', 'E1234567', 'someone'),
          ('old-2', ${org}, 'Nomin', '', '', '', 'someone'),
          ('old-3', ${org}, 'Bat', 'B', '99110000', '', 'someone'),
          ('old-4', ${org}, 'Saraa', '', '', '', 'someone')
      `);
      await tx.execute(sql`
        insert into pms_reservation_guests (id, org_id, reservation_id, guest_id, is_primary)
        values ('link-1', ${org}, ${reservation.id}, 'old-1', true),
          ('link-2', ${org}, ${reservation.id}, 'old-2', false),
          ('link-3', ${org}, ${reservation.id}, 'old-3', false),
          ('link-4', ${org}, ${walkIn.id}, 'old-4', true)
      `);
      await tx.execute(sql`
        update pms_reservations set contact_name = 'Ana Testova', contact_phone = '88112233'
        where id = ${reservation.id}
      `);
      await tx.execute(sql`update pms_room_types set product_id = null`);
    });

    const client = await restarted(org);
    const detail = await client.reservation.get({ id: reservation.id });

    expect(
      detail.guests.map((guest) => [guest.name, guest.documentNumber, guest.isPrimary]),
    ).toEqual([
      ['Bat Bold', 'E1234567', true],
      ['Nomin', '', false],
    ]);
    expect(detail).toMatchObject({ customerName: 'Ana Testova', guestName: 'Bat Bold' });
    expect(
      coreCustomers(org)
        .map((customer) => customer.primaryPhone ?? '')
        .toSorted((a, b) => a.localeCompare(b)),
    ).toEqual(['', '', '88112233', '99110000']);

    const [type] = (await client.roomType.list({ propertyId: place.property.id })).items;

    expect(coreProduct(org, type?.productId ?? '')).toMatchObject({ name: 'Standard' });

    await expect(client.reservation.get({ id: walkIn.id })).resolves.toMatchObject({
      customerName: 'Saraa',
      guestName: 'Saraa',
    });

    const again = await restarted(org);
    const { items } = await again.guest.list({});

    expect(items.map((guest) => guest.name).toSorted((a, b) => a.localeCompare(b))).toEqual([
      'Ana Testova',
      'Bat Bold',
      'Nomin',
      'Saraa',
    ]);
    expect(coreCustomers(org)).toHaveLength(4);
  });
});
