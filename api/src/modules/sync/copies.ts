import type { Customer, Product } from '@erxes/core-contract';
import { and, eq, inArray, lt, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { customers } from '#/db/schema/customers.ts';
import { roomTypes } from '#/db/schema/property.ts';
import { outletItems } from '#/db/schema/restaurant.ts';
import { reservationGuests, reservations } from '#/db/schema/reservations.ts';
import { serviceOrders, services } from '#/db/schema/services.ts';
import { websiteBookings } from '#/db/schema/website.ts';
import { inOrder } from '#/lib/sequence.ts';
import { moveNotesOf, removeNotesOf } from '#/modules/notes/services/notes.ts';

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

type Profile = typeof customers.$inferSelect;

const absorb = async (tx: Tx, keepId: string, merged: Profile) => {
  const mergedId = merged.customerId;

  await tx
    .update(customers)
    .set({
      nationality: sql`coalesce(nullif(${customers.nationality}, ''), ${merged.nationality})`,
      documentType: sql`coalesce(nullif(${customers.documentType}, ''), ${merged.documentType})`,
      documentNumber: sql`coalesce(nullif(${customers.documentNumber}, ''), ${merged.documentNumber})`,
      preferences: sql`coalesce(nullif(${customers.preferences}, ''), ${merged.preferences})`,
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

  await tx
    .update(reservationGuests)
    .set({ isPrimary: true })
    .where(
      and(eq(reservationGuests.customerId, keepId), inArray(reservationGuests.reservationId, led)),
    );

  await tx
    .update(reservationGuests)
    .set({ customerId: keepId })
    .where(eq(reservationGuests.customerId, mergedId));

  await tx.delete(customers).where(eq(customers.customerId, mergedId));
};

export const mergeCustomers = async (tx: Tx, keepId: string, mergedIds: string[]) => {
  const known = await tx
    .select()
    .from(customers)
    .where(inArray(customers.customerId, [keepId, ...mergedIds]));

  const keeps = known.some((profile) => profile.customerId === keepId);
  const merged = known.filter((profile) => profile.customerId !== keepId);
  const [first, ...rest] = merged;

  if (!keeps && first) {
    await tx
      .update(customers)
      .set({ customerId: keepId })
      .where(eq(customers.customerId, first.customerId));
  }

  await inOrder(keeps ? merged : rest, (profile) => absorb(tx, keepId, profile));

  await tx
    .update(reservations)
    .set({ customerId: keepId })
    .where(inArray(reservations.customerId, mergedIds));
  await tx
    .update(websiteBookings)
    .set({ customerId: keepId })
    .where(inArray(websiteBookings.customerId, mergedIds));
  await moveNotesOf(tx, 'guest', mergedIds, keepId);
};

/**
 * Forgets a customer erxes deleted: reservations keep their nights, prices and folios but no
 * longer name them, they leave the guest lists, and their guest details (documents included)
 * go. Run again, it finds nothing left to change.
 */
export const forgetCustomer = async (tx: Tx, id: string) => {
  await tx.update(reservations).set({ customerId: null }).where(eq(reservations.customerId, id));
  await tx.delete(reservationGuests).where(eq(reservationGuests.customerId, id));
  await tx
    .update(websiteBookings)
    .set({ customerId: null })
    .where(eq(websiteBookings.customerId, id));
  await tx.delete(customers).where(eq(customers.customerId, id));
  await removeNotesOf(tx, 'guest', [id]);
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

/** A product erxes archived or removed is no longer sold: its service and outlet lines go off. */
export const retireMenus = async (tx: Tx, productId: string) => {
  await tx
    .update(services)
    .set({ active: false })
    .where(and(eq(services.productId, productId), eq(services.active, true)));
  await tx
    .update(outletItems)
    .set({ active: false })
    .where(and(eq(outletItems.productId, productId), eq(outletItems.active, true)));
};

/** Goods move stock when sold; services don't. */
export const isGoods = (product: Pick<Product, 'kind'>) => product.kind === 'goods';

/** What an outlet's menu line copies of its product, so the point of sale needs no erxes call. */
export const outletItemCopy = (product: Product) => ({
  name: product.name,
  goods: isGoods(product),
  categoryId: product.categoryId,
  imageId: product.imageIds[0] ?? null,
  syncedAt: new Date(product.updatedAt),
});

/**
 * A menu line keeps its product's name, and an outlet's line its category and main image too;
 * its price and description are the hotel's own. A service's orders follow it, so the list reads
 * the same as the menu. A check line or a folio line keeps the name it was sold under.
 */
export const refreshMenus = async (tx: Tx, product: Product) => {
  await tx
    .update(outletItems)
    .set(outletItemCopy(product))
    .where(
      and(
        eq(outletItems.productId, product.id),
        lt(outletItems.syncedAt, new Date(product.updatedAt)),
      ),
    );

  const renamed = await tx
    .update(services)
    .set({ name: product.name, goods: isGoods(product), syncedAt: new Date(product.updatedAt) })
    .where(
      and(eq(services.productId, product.id), lt(services.syncedAt, new Date(product.updatedAt))),
    )
    .returning({ id: services.id });

  await tx
    .update(serviceOrders)
    .set({ name: product.name })
    .where(
      inArray(
        serviceOrders.serviceId,
        renamed.map((line) => line.id),
      ),
    );
};
