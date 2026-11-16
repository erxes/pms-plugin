import type { Customer } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { getTableColumns, inArray } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { core, PERMISSIONS } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { customers } from '#/db/schema/customers.ts';
import { todayIn } from '#/lib/dates.ts';
import { inOrder } from '#/lib/sequence.ts';
import { Day, Email, found, Id, invalid, Short, Text } from '../shared.ts';
import { customerCopy } from '../sync/copies.ts';

const { orgId, syncedAt, ...columns } = getTableColumns(customers);

export const guestColumns = columns;

export type GuestRow = Omit<typeof customers.$inferSelect, 'orgId' | 'syncedAt'>;

export const Guest = createSelectSchema(customers)
  .omit({ orgId: true, syncedAt: true })
  .extend({ personalHidden: z.boolean() });

export const Profile = z.object({
  nationality: Short.default(''),
  documentType: Short.default(''),
  documentNumber: Short.default(''),
  birthDate: Day.nullable().default(null),
  preferences: Text.default(''),
  notes: Text.default(''),
});

export type Profile = z.infer<typeof Profile>;

const Phone = z.union([z.string().trim().min(3).max(40), z.literal('')]);

export const NewGuest = Profile.extend({
  firstName: z.string().trim().min(1).max(100),
  lastName: z.string().trim().max(100).default(''),
  email: Email.default(''),
  phone: Phone.default(''),
});

export type NewGuest = z.infer<typeof NewGuest>;

export const GuestRef = z.union([z.object({ customerId: Id }), NewGuest]);

export type GuestRef = z.infer<typeof GuestRef>;

const PERSONAL = ['documentType', 'documentNumber', 'birthDate'] as const;

export const shownTo = (member: PluginMember) => (guest: GuestRow) => {
  if (member.can(PERMISSIONS.guestPersonal)) return { ...guest, personalHidden: false };

  return { ...guest, documentType: '', documentNumber: '', birthDate: null, personalHidden: true };
};

export const assertProfileAllowed = (member: PluginMember, input: Partial<Profile>) => {
  const sent = PERSONAL.filter((field) => Boolean(input[field]));

  if (sent.length && !member.can(PERMISSIONS.guestPersonal)) {
    throw new ORPCError('FORBIDDEN', {
      message: `You need the ${PERMISSIONS.guestPersonal} permission to set ${sent.join(', ')}`,
    });
  }

  if (input.birthDate && input.birthDate > todayIn('Etc/GMT-14')) {
    throw invalid("Birth date can't be in the future");
  }
};

const fromCore = (error: unknown): never => {
  if (error instanceof ORPCError && error.code === 'NOT_FOUND') {
    throw new ORPCError('NOT_FOUND', { message: 'No such customer in erxes' });
  }

  throw new ORPCError('SERVICE_UNAVAILABLE', {
    message: 'erxes customers could not be reached. Try again shortly.',
    cause: error,
  });
};

export const getCustomer = (org: string, id: string) =>
  core.forOrg(org).customers.get({ id }).catch(fromCore);

export const customerOf = async (
  org: string,
  person: Pick<NewGuest, 'firstName' | 'lastName' | 'email' | 'phone'>,
) => {
  const name = {
    ...(person.firstName && { firstName: person.firstName }),
    ...(person.lastName && { lastName: person.lastName }),
  };

  if (!person.phone && !person.email) {
    return core
      .forOrg(org)
      .customers.create({ ...name, state: 'customer' })
      .catch(fromCore);
  }

  const result = await core
    .forOrg(org)
    .customers.findOrCreate({
      ...name,
      ...(person.phone && { primaryPhone: person.phone }),
      ...(person.email && { primaryEmail: person.email }),
      state: 'customer',
    })
    .catch(fromCore);

  return result.customer;
};

const given = (own: Partial<Profile>): Partial<Profile> => ({
  ...(own.nationality && { nationality: own.nationality }),
  ...(own.documentType && { documentType: own.documentType }),
  ...(own.documentNumber && { documentNumber: own.documentNumber }),
  ...(own.birthDate && { birthDate: own.birthDate }),
  ...(own.preferences && { preferences: own.preferences }),
  ...(own.notes && { notes: own.notes }),
});

export const linkCustomer = async (
  tx: Tx,
  org: string,
  customer: Customer,
  own: Partial<Profile> = {},
) => {
  const fields = { ...customerCopy(customer), ...given(own) };

  const [row] = await tx
    .insert(customers)
    .values({ orgId: org, customerId: customer.id, ...fields })
    .onConflictDoUpdate({ target: [customers.orgId, customers.customerId], set: fields })
    .returning(columns);

  return found(row, 'The guest was not saved');
};

export interface Linked {
  customerId: string;
  customer: Customer | null;
  own: Partial<Profile>;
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
