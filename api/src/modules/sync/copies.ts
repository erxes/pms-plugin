import type { Customer, Product } from '@erxes/core-contract';
import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { customers } from '#/db/schema/customers.ts';
import { roomTypes } from '#/db/schema/property.ts';
import { guests, reservationGuests, reservations } from '#/db/schema/reservations.ts';
import { inOrder } from '#/lib/sequence.ts';

const nameOf = (customer: Pick<Customer, 'firstName' | 'middleName' | 'lastName'>) =>
  [customer.firstName, customer.middleName, customer.lastName].filter(Boolean).join(' ');

export const customerCopy = (customer: Customer) => ({
  name: nameOf(customer) || customer.primaryPhone || customer.primaryEmail || '',
  phone: customer.primaryPhone,
  email: customer.primaryEmail,
  syncedAt: new Date(customer.updatedAt),
});

export const refreshCustomer = (tx: Tx, customer: Customer) =>
  tx
    .update(customers)
    .set(customerCopy(customer))
    .where(
      and(
        eq(customers.customerId, customer.id),
        lt(customers.syncedAt, new Date(customer.updatedAt)),
      ),
    );

const absorb = async (tx: Tx, keepId: string, mergedId: string) => {
  const [merged] = await tx.select().from(customers).where(eq(customers.customerId, mergedId));

  if (!merged) return;

  await tx
    .update(customers)
    .set({
      nationality: sql`coalesce(nullif(${customers.nationality}, ''), ${merged.nationality})`,
      documentType: sql`coalesce(nullif(${customers.documentType}, ''), ${merged.documentType})`,
      documentNumber: sql`coalesce(nullif(${customers.documentNumber}, ''), ${merged.documentNumber})`,
      preferences: sql`coalesce(nullif(${customers.preferences}, ''), ${merged.preferences})`,
      notes: sql`coalesce(nullif(${customers.notes}, ''), ${merged.notes})`,
      birthDate: sql`coalesce(${customers.birthDate}, ${merged.birthDate})`,
    })
    .where(eq(customers.customerId, keepId));

  const both = tx
    .select({ reservationId: reservationGuests.reservationId })
    .from(reservationGuests)
    .where(eq(reservationGuests.customerId, keepId));

  const doubled = await tx
    .delete(reservationGuests)
    .where(
      and(
        eq(reservationGuests.customerId, mergedId),
        inArray(reservationGuests.reservationId, both),
      ),
    )
    .returning({
      reservationId: reservationGuests.reservationId,
      isPrimary: reservationGuests.isPrimary,
    });

  const led = doubled.filter((link) => link.isPrimary).map((link) => link.reservationId);

  if (led.length) {
    await tx
      .update(reservationGuests)
      .set({ isPrimary: true })
      .where(
        and(
          eq(reservationGuests.customerId, keepId),
          inArray(reservationGuests.reservationId, led),
        ),
      );
  }

  await tx
    .update(reservationGuests)
    .set({ customerId: keepId })
    .where(eq(reservationGuests.customerId, mergedId));

  await tx.delete(customers).where(eq(customers.customerId, mergedId));
};

export const mergeCustomers = async (tx: Tx, keepId: string, mergedIds: string[]) => {
  if (!mergedIds.length) return;

  const known = await tx
    .select({ id: customers.customerId })
    .from(customers)
    .where(inArray(customers.customerId, [keepId, ...mergedIds]));

  const profiles = new Set(known.map((profile) => profile.id));
  const merged = mergedIds.filter((id) => profiles.has(id));
  const [first, ...rest] = merged;

  if (!profiles.has(keepId) && first) {
    await tx.update(customers).set({ customerId: keepId }).where(eq(customers.customerId, first));
  }

  await inOrder(profiles.has(keepId) ? merged : rest, (id) => absorb(tx, keepId, id));

  await tx
    .update(reservations)
    .set({ customerId: keepId })
    .where(inArray(reservations.customerId, mergedIds));
  await tx.update(guests).set({ customerId: keepId }).where(inArray(guests.customerId, mergedIds));
};

export const productCopy = (product: Product) => ({
  name: product.name,
  description: product.description ?? '',
  syncedAt: new Date(product.updatedAt),
});

export const refreshRoomTypes = (tx: Tx, product: Product) =>
  tx
    .update(roomTypes)
    .set(productCopy(product))
    .where(
      and(eq(roomTypes.productId, product.id), lt(roomTypes.syncedAt, new Date(product.updatedAt))),
    );
