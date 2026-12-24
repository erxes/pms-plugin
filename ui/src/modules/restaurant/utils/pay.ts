import { fromAmountInput } from 'erxes-ui';

/** What a check still asks for: once billed on its own folio, what earlier payments left. */
export const owedOf = (check: {
  folioId: string | null;
  reservationId: string | null;
  due: number;
  balance: number | null;
}) => (check.folioId && !check.reservationId ? (check.balance ?? check.due) : check.due);

/** Whether a check billed on its own folio still has money to take: a QR code left unpaid, say. */
export const isUnpaid = (
  check: Parameters<typeof owedOf>[0] & { status: 'open' | 'closed' | 'voided' },
) =>
  check.status === 'closed' &&
  check.folioId !== null &&
  !check.reservationId &&
  (check.balance ?? 0) > 0;

interface Handed {
  amount: number;
  given: number;
}

/** What is left to pay after the tenders not yet on the folio. */
export const leftToPay = (owed: number, tenders: readonly Handed[]) =>
  Math.max(owed - tenders.reduce((sum, tender) => sum + tender.amount, 0), 0);

/** The change to hand back: what each tender gave over what it paid. */
export const changeOf = (tenders: readonly Handed[]) =>
  tenders.reduce((sum, tender) => sum + tender.given - tender.amount, 0);

/**
 * The tender the keypad holds: `typed` in major units, or what is left when nothing is typed.
 * Only cash may be more than what is left, the rest of it is change.
 */
export const keyedTender = (typed: string, method: string, left: number, currency: string) => {
  const given = typed ? fromAmountInput(typed, currency) : left;

  return {
    amount: Math.min(given, left),
    given,
    tooMuch: method !== 'cash' && given > left,
  };
};

/** The tenders as the check takes them: the change in `given` stays in the till. */
export const paymentsOf = <M extends string>(handed: readonly { method: M; amount: number }[]) =>
  handed.map(({ method, amount }) => ({ method, amount }));
