import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, inArray, isNull, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { bankCredits } from '#/db/schema/bankCredits.ts';
import { folioPayments } from '#/db/schema/folios.ts';
import { reservations } from '#/db/schema/reservations.ts';
import { todayIn } from '#/lib/dates.ts';
import { MAX_MONEY } from '#/lib/validation.ts';
import { lockReservation } from '#/modules/reservations/models/model.ts';
import { owedNow } from '#/modules/website/procedures/reservations.ts';
import { folioOfReservation } from '../models/model.ts';
import { totalOf } from './balances.ts';
import { recordPayment } from './record.ts';

export const BankLine = z.object({
  id: z.string().trim().min(1).max(200),
  date: z.string().max(100).nullable(),
  amount: z.int().positive(),
  description: z.string().max(5000),
});

export const BankException = BankLine.extend({
  reason: z.enum([
    'unknown_reference',
    'ambiguous_reference',
    'invalid_date',
    'closed_booking',
    'amount_mismatch',
    'pending_invoice',
  ]),
  reservationNumber: z.string().nullable(),
  expected: z.int().nonnegative().nullable(),
});

type Line = z.infer<typeof BankLine>;

type Exception = z.infer<typeof BankException>;

type Account = { bankCode: string; accountNumber: string };

type Booking = { id: string; number: string };

const failLine = (
  line: Line,
  reason: Exception['reason'],
  booking?: Booking,
  expected: number | null = null,
): Exception => ({ ...line, reason, reservationNumber: booking?.number ?? null, expected });

/** Match a complete booking number in the note, including any configured separators. */
const words = (line: Line) =>
  (
    line.description
      .replace(/\s*[^\s:]+:\s*\d{6}(?:\s.*)?$/u, '')
      .toUpperCase()
      .match(/[\p{L}\p{N}_./#-]+/gu) ?? []
  )
    .filter((item) => item.length <= 100)
    .slice(0, 40);

const withinBooking = (line: Line, createdAt: Date) => {
  const date = (line.date ?? '').trim().replace(' ', 'T');

  if (z.iso.date().safeParse(date).success) {
    const zone = 'Asia/Ulaanbaatar';

    return date >= todayIn(zone, createdAt) && date <= todayIn(zone);
  }

  if (!z.iso.datetime({ offset: true, local: true }).safeParse(date).success) return false;

  const at = Date.parse(/(?:Z|[+-]\d{2}:\d{2})$/u.test(date) ? date : `${date}+08:00`);

  return at >= createdAt.getTime() && at <= Date.now();
};

const existingCredit = async (tx: Tx, account: Account, lines: Line[]) => {
  const matched = await tx
    .select({ id: bankCredits.transactionId })
    .from(bankCredits)
    .where(
      and(
        eq(bankCredits.bankCode, account.bankCode),
        eq(bankCredits.accountNumber, account.accountNumber),
        inArray(
          bankCredits.transactionId,
          lines.map((line) => line.id),
        ),
      ),
    );

  return new Set(matched.map(({ id }) => id));
};

const findBookings = async (tx: Tx, propertyId: string, reference: string[]) => {
  if (!reference.length) return [];

  return tx
    .select({ id: reservations.id, number: reservations.number })
    .from(reservations)
    .where(
      and(
        eq(reservations.propertyId, propertyId),
        isNull(reservations.archivedAt),
        inArray(sql<string>`upper(${reservations.number})`, reference),
      ),
    );
};

const applyCredit = async (
  tx: Tx,
  member: PluginMember,
  account: Account,
  line: Line,
  booking: Booking,
): Promise<Exception | 'recorded' | 'known'> => {
  const credits = await existingCredit(tx, account, [line]);

  if (credits.has(line.id)) return 'known';

  const folio = await folioOfReservation(tx, booking.id);
  const reservation = await lockReservation(tx, booking.id);

  if (!withinBooking(line, reservation.createdAt)) {
    return failLine(line, 'invalid_date', booking);
  }

  if (
    reservation.archivedAt ||
    reservation.number !== booking.number ||
    !['pending', 'confirmed', 'checked_in'].includes(reservation.status) ||
    folio.status !== 'open'
  ) {
    return failLine(line, 'closed_booking', booking);
  }

  const payments = await tx
    .select({
      method: folioPayments.method,
      status: folioPayments.status,
      reference: folioPayments.reference,
      amount: folioPayments.amount,
    })
    .from(folioPayments)
    .where(eq(folioPayments.folioId, folio.id));

  if (
    payments.some(
      (p) => p.method === 'bank_transfer' && p.reference === line.id && p.amount === line.amount,
    )
  )
    return 'known';

  const expected =
    reservation.status === 'checked_in'
      ? Math.max(0, (await totalOf(tx, folio.id)).balance)
      : await owedNow(tx, reservation);

  if (expected !== line.amount || line.amount > MAX_MONEY) {
    return failLine(line, 'amount_mismatch', booking, expected);
  }

  if (payments.some((p) => p.method === 'invoice' && p.status === 'pending')) {
    return failLine(line, 'pending_invoice', booking, expected);
  }

  const [claim] = await tx
    .insert(bankCredits)
    .values({ orgId: member.orgId, ...account, transactionId: line.id, folioId: folio.id })
    .onConflictDoNothing()
    .returning({ id: bankCredits.id });

  if (!claim) return 'known';

  await recordPayment(tx, member, folio, {
    method: 'bank_transfer',
    amount: line.amount,
    reference: line.id,
  });

  return 'recorded';
};

export const reconcileCredits = async (
  tx: Tx,
  member: PluginMember,
  account: Account,
  propertyId: string,
  lines: Line[],
) => {
  const already = await existingCredit(tx, account, lines);

  const newLines = lines
    .filter((line) => !already.has(line.id))
    .map((line) => ({ line, reference: new Set(words(line)) }));

  const bookings = await findBookings(tx, propertyId, [
    ...new Set(newLines.flatMap(({ reference }) => [...reference])),
  ]);

  const candidates = newLines.map(({ line, reference }) => ({
    line,
    bookings: bookings.filter((booking) => reference.has(booking.number.toUpperCase())),
  }));

  const counts = new Map<string, number>();

  for (const candidate of candidates) {
    const [booking] = candidate.bookings;

    if (booking && candidate.bookings.length === 1) {
      counts.set(booking.id, (counts.get(booking.id) ?? 0) + 1);
    }
  }

  const exceptions: Exception[] = [];
  const matches: { line: Line; booking: Booking }[] = [];

  for (const { line, bookings: matching } of candidates) {
    const [booking] = matching;

    if (!booking) {
      exceptions.push(failLine(line, 'unknown_reference'));
    } else if (matching.length > 1 || counts.get(booking.id) !== 1) {
      exceptions.push(
        failLine(line, 'ambiguous_reference', matching.length === 1 ? booking : undefined),
      );
    } else {
      matches.push({ line, booking });
    }
  }

  // Keep reservation and folio locks in the same order across reconciliations.
  const results = await matches
    .toSorted((a, b) => a.booking.id.localeCompare(b.booking.id))
    .reduce(async (previous, { line, booking }) => {
      const result = await previous;

      result.push(await applyCredit(tx, member, account, line, booking));

      return result;
    }, Promise.resolve<(Exception | 'recorded' | 'known')[]>([]));

  let recorded = 0;
  let known = already.size;

  for (const result of results) {
    if (result === 'recorded') recorded += 1;
    else if (result === 'known') known += 1;
    else exceptions.push(result);
  }

  return { recorded, known, exceptions };
};
