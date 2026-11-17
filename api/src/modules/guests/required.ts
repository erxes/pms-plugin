import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { customers } from '#/db/schema/customers.ts';
import type { GUEST_DETAILS } from '#/db/schema/property.ts';
import { conflict, found } from '../shared.ts';

type Detail = (typeof GUEST_DETAILS)[number];

const NAMES = {
  phone: 'phone',
  email: 'email',
  nationality: 'nationality',
  document: 'ID document',
} satisfies Record<Detail, string>;

export const assertDetailsGiven = async (tx: Tx, customerId: string, required: Detail[]) => {
  if (required.length === 0) return;

  const guest = found(
    (await tx.select().from(customers).where(eq(customers.customerId, customerId)))[0],
    'No such guest',
  );

  const given = {
    phone: Boolean(guest.phone?.trim()),
    email: Boolean(guest.email?.trim()),
    nationality: Boolean(guest.nationality.trim()),
    document: Boolean(guest.documentType.trim() && guest.documentNumber.trim()),
  } satisfies Record<Detail, boolean>;

  const missing = required.filter((detail) => !given[detail]);

  if (missing.length) {
    throw conflict(
      `Add the guest’s ${missing.map((detail) => NAMES[detail]).join(', ')} before check-in`,
      { code: 'GUEST_DETAILS_MISSING', missing, customerId },
    );
  }
};
