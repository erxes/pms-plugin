import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { ITEM_KINDS } from '#/db/schema/folios.ts';
import {
  CHANNELS,
  type PriceSnapshot,
  RESERVATION_STATUSES,
  reservations,
} from '#/db/schema/reservations.ts';
import { fail } from '#/lib/errors.ts';
import { nightsOf } from '#/lib/dates.ts';
import { Day, Id, Money, Short, Text } from '#/lib/validation.ts';
import { SYSTEM_SOURCES } from '#/modules/folios/models/model.ts';
import { NoteText } from '#/modules/notes/models/model.ts';
import type { RatePlanRow } from '#/modules/rates/services/quote.ts';
import { eq } from 'drizzle-orm';
import { reservationColumns } from '../models/model.ts';
import { People } from './party.ts';
import { setPrice, spread } from './setPrice.ts';

/** What one reservation from an old system looks like, and the rules for writing it as it stood. */
const At = z.coerce.date();

const ImportedCharge = z.object({
  kind: z.enum(ITEM_KINDS).default('room'),
  description: Short.min(1),
  serviceDate: Day,
  quantity: z.int().min(1).max(1000).default(1),
  unitPrice: Money,
  taxAmount: Money.default(0),
  amount: Money,
  productId: Id.nullable().default(null),
});

const ImportedPayment = z.object({
  method: z.enum(['cash', 'card', 'bank_transfer', 'other']).default('other'),
  amount: Money.min(1),
  status: z.enum(['paid', 'refunded']).default('paid'),
  reference: Short.default(''),
  paidAt: At,
  /** The payment's id in the old system. It is unique on the folio. */
  externalId: Short.min(1),
});

export const Imported = z
  .object({
    /** The record's id in the old system: importing it again returns the first copy. */
    externalReference: Short.min(1),
    propertyId: Id,
    roomTypeId: Id,
    ratePlanId: Id,
    roomId: Id.nullable().default(null),
    checkIn: Day,
    checkOut: Day,
    adults: z.int().min(1).max(50).default(1),
    children: z.int().min(0).max(50).default(0),
    channel: z.enum(CHANNELS).default('direct'),
    status: z.enum(RESERVATION_STATUSES),
    /** What the guest agreed to pay for the room, before any later charges. */
    totalAmount: Money,
    discount: Money.default(0),
    groupName: Short.default(''),
    specialRequests: Text.default(''),
    /** The first staff note on the reservation. */
    notes: NoteText.default(''),
    cancelReason: Short.default(''),
    createdAt: At,
    confirmedAt: At.nullable().default(null),
    cancelledAt: At.nullable().default(null),
    checkedInAt: At.nullable().default(null),
    checkedOutAt: At.nullable().default(null),
    charges: z.array(ImportedCharge).max(400).default([]),
    payments: z
      .array(ImportedPayment)
      .max(100)
      .default([])
      .refine((list) => new Set(list.map((one) => one.externalId)).size === list.length, {
        message: 'Each payment needs its own externalId',
      }),
  })
  .extend(People.shape);

export type Imported = z.infer<typeof Imported>;

export const STAYED = new Set<string>(['checked_in', 'checked_out']);
export const HOLDS_ROOM = new Set<string>(['pending', 'confirmed', 'checked_in']);
export const FINISHED = new Set<string>(['checked_out', 'cancelled', 'no_show']);

/** The old system kept one total, not nightly prices: it is spread over the nights. */
export const snapshotOf = (input: Imported, plan: RatePlanRow): PriceSnapshot =>
  setPrice(plan, {
    nights: spread(input.totalAmount + input.discount, nightsOf(input.checkIn, input.checkOut)),
    discount: input.discount,
    quotedAt: input.createdAt,
  });

export const assertConsistent = (input: Imported) => {
  if (input.checkOut <= input.checkIn)
    throw fail('CHECK_OUT_BEFORE_CHECK_IN', 'Check-out must be after check-in');

  if (STAYED.has(input.status) && !input.roomId)
    throw fail('ROOM_REQUIRED', 'A stay that happened needs its room');

  if (STAYED.has(input.status) && !input.checkedInAt)
    throw fail('WRONG_STATUS', 'A stay that happened needs its check-in time', {
      status: input.status,
    });

  if (input.status === 'checked_out' && !input.checkedOutAt)
    throw fail('WRONG_STATUS', 'A finished stay needs its check-out time', {
      status: input.status,
    });
};

/** What starts the idempotency key of each reservation and payment brought from an old system. */
export const IMPORTED_KEY = 'import:';

/** Imports are keyed on the unique idempotency key, so a desk or OTA reference never matches. */
export const keyOf = (externalReference: string) => `${IMPORTED_KEY}${externalReference}`;

/**
 * The reservation an earlier run imported from this record. The key is the organisation's, so one
 * imported into another property is `TAKEN`, never returned.
 */
export const existing = async (
  tx: Tx,
  input: Pick<Imported, 'externalReference' | 'propertyId'>,
) => {
  const [same] = await tx
    .select(reservationColumns)
    .from(reservations)
    .where(eq(reservations.idempotencyKey, keyOf(input.externalReference)));

  if (same && same.propertyId !== input.propertyId) {
    throw fail('TAKEN', 'That externalReference was imported into another property', {
      field: 'externalReference',
    });
  }

  return same;
};

/**
 * An unconfirmed booking keeps its room until the day it starts, so the desk can confirm it
 * and nobody sells the room under it meanwhile.
 */
export const heldUntilOf = (input: Imported) => {
  if (input.status !== 'pending') return null;

  const start = new Date(`${input.checkIn}T00:00:00Z`);

  return start.getTime() > Date.now() ? start : null;
};

/**
 * Room charges are written as the nights 4.0 posts itself, one per date, so an early
 * departure or a shortened stay voids them. Any other charge keeps the import's source.
 */
export const sourcesOf = (reservationId: string, charges: Imported['charges']) => {
  const nights = new Set<string>();

  return charges.map((charge) => {
    if (charge.kind !== 'room' || nights.has(charge.serviceDate))
      return { sourceType: 'import', sourceId: null };

    nights.add(charge.serviceDate);

    return {
      sourceType: SYSTEM_SOURCES.roomNight,
      sourceId: `${reservationId}:${charge.serviceDate}`,
    };
  });
};
