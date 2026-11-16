import { ORPCError } from '@orpc/server';
import { and, eq, isNotNull, isNull, sql } from 'drizzle-orm';
import { db, type Tx, withOrg } from '#/db/client.ts';
import { customers } from '#/db/schema/customers.ts';
import { properties, roomTypes } from '#/db/schema/property.ts';
import { guests, reservationGuests, reservations } from '#/db/schema/reservations.ts';
import { inOrder } from '#/lib/sequence.ts';
import { logger } from '#/logger.ts';
import { customerOf, getCustomer, giveBirthDate, linkCustomer } from '../guests/link.ts';
import { productCopy } from './copies.ts';
import { createRoomProduct } from './core-products.ts';

interface Person {
  customerId: string | null;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
}

const reachable = (person: Person) => ({
  firstName: person.firstName.slice(0, 100),
  lastName: person.lastName.slice(0, 100),
  email: person.email,
  phone: person.phone.length >= 3 && person.phone.length <= 40 ? person.phone : '',
});

const unlessGone = (error: unknown) => {
  if (error instanceof ORPCError && error.code === 'NOT_FOUND') return null;

  throw error;
};

const coreCustomerOf = async (org: string, person: Person) => {
  const known = person.customerId
    ? await getCustomer(org, person.customerId).catch(unlessGone)
    : null;

  return known ?? customerOf(org, reachable(person));
};

const relink = async (tx: Tx, guestId: string, customerId: string) => {
  await tx.execute(sql`
    delete from pms_reservation_guests rg
    where rg.guest_id = ${guestId} and rg.customer_id is null and exists (
      select 1 from pms_reservation_guests other
      where other.reservation_id = rg.reservation_id and other.customer_id = ${customerId}
    )
  `);
  await tx
    .update(reservationGuests)
    .set({ customerId })
    .where(and(eq(reservationGuests.guestId, guestId), isNull(reservationGuests.customerId)));
  await tx.update(guests).set({ customerId }).where(eq(guests.id, guestId));
  await tx.execute(sql`
    update pms_reservations r set customer_id = ${customerId}
    where r.customer_id is null
      and r.contact_name = '' and r.contact_email = '' and r.contact_phone = ''
      and exists (
        select 1 from pms_reservation_guests rg
        where rg.reservation_id = r.id and rg.customer_id = ${customerId} and rg.is_primary
      )
  `);
};

const pendingOf = (org: string) =>
  withOrg(org, async (tx) => ({
    guests: await tx
      .select()
      .from(guests)
      .where(
        sql`not exists (select 1 from pms_customers c where c.customer_id = ${guests.customerId})
          or exists (select 1 from pms_reservation_guests rg where rg.guest_id = ${guests.id} and rg.customer_id is null)`,
      ),
    bookers: await tx
      .select({
        id: reservations.id,
        customerId: reservations.customerId,
        contactName: reservations.contactName,
        email: reservations.contactEmail,
        phone: reservations.contactPhone,
      })
      .from(reservations)
      .where(
        sql`(${reservations.customerId} is null and (${reservations.contactName} <> '' or ${reservations.contactEmail} <> '' or ${reservations.contactPhone} <> ''))
          or (${reservations.customerId} is not null and not exists (select 1 from pms_customers c where c.customer_id = ${reservations.customerId}))`,
      ),
    roomTypes: await tx
      .select({
        id: roomTypes.id,
        name: roomTypes.name,
        description: roomTypes.description,
        currency: properties.currency,
      })
      .from(roomTypes)
      .innerJoin(properties, eq(properties.id, roomTypes.propertyId))
      .where(isNull(roomTypes.productId)),
    birthDates: await tx.$count(customers, isNotNull(customers.birthDate)),
  }));

type Pending = Awaited<ReturnType<typeof pendingOf>>;

const moveGuests = (org: string, pending: Pending['guests']) =>
  inOrder(pending, async (guest) => {
    const customer = await coreCustomerOf(org, guest);

    await withOrg(org, async (tx) => {
      await linkCustomer(tx, org, customer, guest);
      await tx
        .update(customers)
        .set({ birthDate: guest.birthDate })
        .where(and(eq(customers.customerId, customer.id), isNull(customers.birthDate)));
      await relink(tx, guest.id, customer.id);
    });
  });

const nameOf = (contact: string) => {
  const [firstName = '', ...rest] = contact.trim().split(/\s+/);

  return { firstName, lastName: rest.join(' ') };
};

const moveBookers = (org: string, pending: Pending['bookers']) =>
  inOrder(pending, async ({ id, contactName, ...contact }) => {
    const customer = await coreCustomerOf(org, { ...contact, ...nameOf(contactName) });

    await withOrg(org, async (tx) => {
      await linkCustomer(tx, org, customer);
      await tx.update(reservations).set({ customerId: customer.id }).where(eq(reservations.id, id));
    });
  });

const moveRoomTypes = (org: string, pending: Pending['roomTypes']) =>
  inOrder(pending, async ({ id, ...room }) => {
    const product = await createRoomProduct(org, room);

    await withOrg(org, (tx) =>
      tx
        .update(roomTypes)
        .set({ ...productCopy(product), productId: product.id })
        .where(and(eq(roomTypes.id, id), isNull(roomTypes.productId))),
    );
  });

const moveBirthDates = async (org: string) => {
  const held = await withOrg(org, (tx) =>
    tx
      .select({ customerId: customers.customerId, birthDate: customers.birthDate })
      .from(customers)
      .where(isNotNull(customers.birthDate)),
  );

  await inOrder(held, async ({ customerId, birthDate }) => {
    const customer = await getCustomer(org, customerId).catch(unlessGone);

    if (customer) await giveBirthDate(org, customer, birthDate);

    if (!customer || (customer.birthDate && customer.birthDate !== birthDate)) {
      logger.warn({ orgId: org, customerId }, 'a guest birth date was not copied to erxes');
    }

    await withOrg(org, (tx) =>
      tx.update(customers).set({ birthDate: null }).where(eq(customers.customerId, customerId)),
    );
  });
};

const countOf = (pending: Pending) => ({
  guests: pending.guests.length,
  reservations: pending.bookers.length,
  roomTypes: pending.roomTypes.length,
  birthDates: pending.birthDates,
});

const nothing = (pending: Pending) => Object.values(countOf(pending)).every((count) => !count);

const locked = <T>(org: string, run: () => Promise<T>) =>
  db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`pms:move:${org}`}))`);

    return run();
  });

let last: Promise<unknown> = Promise.resolve();

const inTurn = <T>(run: () => Promise<T>) => {
  const turn = last.then(run);

  last = turn.catch(() => undefined);

  return turn;
};

const moves = new Map<string, Promise<void>>();

const move = async (org: string) => {
  if (nothing(await pendingOf(org))) return;

  await inTurn(() =>
    locked(org, async () => {
      const pending = await pendingOf(org);

      await moveGuests(org, pending.guests);
      await moveBookers(org, pending.bookers);
      await moveRoomTypes(org, pending.roomTypes);
      await moveBirthDates(org).catch((error: unknown) => {
        logger.error({ err: error, orgId: org }, 'guest birth dates were not copied to erxes');
      });

      if (!nothing(pending)) {
        logger.info({ orgId: org, ...countOf(pending) }, 'moved guests and room types onto core');
      }
    }),
  );
};

export const ensureMoved = (org: string) => {
  const running = moves.get(org);

  if (running) return running;

  const started = move(org).catch((error: unknown) => {
    moves.delete(org);

    throw error;
  });

  moves.set(org, started);

  return started;
};
