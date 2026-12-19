import { type Customer, ERRORS as CORE_ERRORS } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq, getTableColumns, inArray } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { fail, found } from '#/lib/errors.ts';
import { fromCore } from '#/lib/coreErrors.ts';
import { customers } from '#/db/schema/customers.ts';
import { inOrder } from '#/lib/sequence.ts';
import { Email, Id, Short, Text } from '#/lib/validation.ts';
import { NoteText } from '#/modules/notes/models/model.ts';
import { addTypedNote } from '#/modules/notes/services/notes.ts';
import { customerCopy } from '#/modules/sync/copies.ts';

// `notes` is the old free text, now a guest note in `pms_notes`: nothing reads it.
const { orgId, syncedAt, notes, ...columns } = getTableColumns(customers);

export const guestColumns = columns;

export type GuestRow = Omit<typeof customers.$inferSelect, 'orgId' | 'syncedAt' | 'notes'>;

export const Guest = createSelectSchema(customers)
  .omit({ orgId: true, syncedAt: true, notes: true })
  .extend({ personalHidden: z.boolean() });

export const Profile = z.object({
  nationality: Short.optional(),
  documentType: Short.optional(),
  documentNumber: Short.optional(),
  preferences: Text.optional(),
});

export type Profile = z.infer<typeof Profile>;

const Phone = z.union([z.string().trim().min(3).max(40), z.literal('')]);

export const NewGuest = Profile.extend({
  /** The guest's first staff note; later ones go through `note.add`. */
  notes: NoteText.optional(),
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().max(100).default(''),
  email: Email.default(''),
  phone: Phone.default(''),
});

export type NewGuest = z.infer<typeof NewGuest>;

export const GuestRef = z.union([z.object({ customerId: Id }), NewGuest]);

export type GuestRef = z.infer<typeof GuestRef>;

const PERSONAL = ['documentType', 'documentNumber'] as const;

export const shownTo = (member: PluginMember) => (guest: GuestRow) => {
  if (member.can(PERMISSIONS.guestPersonal)) return { ...guest, personalHidden: false };

  return { ...guest, documentType: '', documentNumber: '', personalHidden: true };
};

export const assertProfileAllowed = (member: PluginMember, input: Partial<Profile>) => {
  // An empty value counts too: clearing a document is a change to it.
  const sent = PERSONAL.filter((field) => input[field] !== undefined);

  if (sent.length && !member.can(PERMISSIONS.guestPersonal)) {
    throw fail(
      'NOT_ALLOWED',
      `You need the ${PERMISSIONS.guestPersonal} permission to set ${sent.join(', ')}`,
      { permission: PERMISSIONS.guestPersonal },
    );
  }
};

const customersFailed = fromCore('customers', 'customer');

export const getCustomer = (org: string, id: string) =>
  core.forOrg(org).customers.get({ id }).catch(customersFailed);

export const customerOf = async (
  org: string,
  person: Pick<NewGuest, 'firstName' | 'lastName' | 'email' | 'phone'>,
) => {
  const name = {
    ...(person.firstName && { firstName: person.firstName }),
    ...(person.lastName && { lastName: person.lastName }),
  };

  const customersOf = core.forOrg(org).customers;

  if (!person.phone && !person.email) {
    return customersOf.create({ ...name, state: 'customer' }).catch(customersFailed);
  }

  // The email is who the guest is: they look their bookings up and sign in with it. Core matches
  // an email or a phone, so the phone is sent only without an email, or a shared phone would
  // book this guest onto someone else.
  const { customer } = await customersOf
    .findOrCreate({
      ...name,
      ...(person.email ? { primaryEmail: person.email } : { primaryPhone: person.phone }),
      state: 'customer',
    })
    .catch(customersFailed);

  if (!person.email || !person.phone) return customer;

  if ([customer.primaryPhone, ...customer.phones].includes(person.phone)) return customer;

  if (customer.primaryPhone) {
    return customersOf
      .update({ id: customer.id, phones: [...customer.phones, person.phone] })
      .catch(customersFailed);
  }

  return customersOf.update({ id: customer.id, primaryPhone: person.phone }).catch((error) => {
    // Core would also promote the first entry in phones to primary. A shared number
    // cannot be saved on this customer until they have their own primary number.
    if (
      error instanceof ORPCError &&
      error.code === 'TAKEN' &&
      CORE_ERRORS.TAKEN.data.safeParse(error.data).data?.field === 'primaryPhone'
    )
      return customer;

    return customersFailed(error);
  });
};

const IDENTITY = ['nationality', 'documentType', 'documentNumber'] as const;

const given = (own: Partial<Profile>): Partial<Profile> => ({
  ...(own.nationality && { nationality: own.nationality }),
  ...(own.documentType && { documentType: own.documentType }),
  ...(own.documentNumber && { documentNumber: own.documentNumber }),
  ...(own.preferences && { preferences: own.preferences }),
});

/** What a new guest's form typed about them: their profile and a first note. */
type Typed = Partial<Profile> & { notes?: string | undefined };

export const linkCustomer = async (
  tx: Tx,
  org: string,
  customer: Customer,
  own: Partial<Profile> = {},
) => {
  const [known] = await tx
    .select(columns)
    .from(customers)
    .where(eq(customers.customerId, customer.id));

  // Someone typed as a new guest with a known customer's email (or phone, without one) is that
  // customer. Their identity on file stays: only `guest.update` changes a nationality or a
  // document.
  const typed = Object.entries(given(own)).filter(
    ([field]) =>
      !IDENTITY.some((name) => name === field) ||
      !Object.entries(known ?? {}).some(([name, value]) => name === field && value),
  );

  const fields = { ...customerCopy(customer), ...Object.fromEntries(typed) };

  const [row] = await tx
    .insert(customers)
    .values({ orgId: org, customerId: customer.id, ...fields })
    .onConflictDoUpdate({ target: [customers.orgId, customers.customerId], set: fields })
    .returning(columns);

  return found(row, 'guest');
};

export interface Linked {
  customerId: string;
  customer: Customer | null;
  own: Typed;
}

export const knownGuests = async (org: string, ids: string[]) => {
  if (!ids.length) return new Set<string>();

  const rows = await withOrg(org, (tx) =>
    tx
      .select({ id: customers.customerId })
      .from(customers)
      .where(inArray(customers.customerId, ids)),
  );

  return new Set(rows.map((row) => row.id));
};

export const resolveGuests = async (member: PluginMember, refs: GuestRef[]) => {
  const known = await knownGuests(
    member.orgId,
    refs.flatMap((ref) => ('customerId' in ref ? [ref.customerId] : [])),
  );

  const linked = new Map<string, Linked>();

  await inOrder(refs, async (ref) => {
    if ('customerId' in ref && known.has(ref.customerId)) {
      linked.set(ref.customerId, { customerId: ref.customerId, customer: null, own: {} });

      return;
    }

    if ('customerId' in ref) {
      const customer = await getCustomer(member.orgId, ref.customerId);

      linked.set(customer.id, { customerId: customer.id, customer, own: {} });

      return;
    }

    assertProfileAllowed(member, ref);

    const customer = await customerOf(member.orgId, ref);

    linked.set(customer.id, { customerId: customer.id, customer, own: ref });
  });

  return [...linked.values()];
};

export const saveLinks = (tx: Tx, org: string, linked: Linked[]) =>
  inOrder(linked, async ({ customer, own }) => {
    if (customer) await linkCustomer(tx, org, customer, own);
  });

/** Adds the first note typed with each new guest. A guest picked from the list brings none. */
export const addGuestNotes = (tx: Tx, member: PluginMember, linked: Linked[]) =>
  inOrder(linked, ({ customerId, own }) =>
    addTypedNote(tx, member, { type: 'guest', id: customerId }, own.notes),
  );
