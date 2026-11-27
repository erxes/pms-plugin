/** What a check still asks for: once billed on its own folio, what earlier payments left. */
export const owedOf = (check: {
  folioId: string | null;
  reservationId: string | null;
  due: number;
  balance: number | null;
}) => (check.folioId && !check.reservationId ? (check.balance ?? check.due) : check.due);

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

/** A gateway payment still waiting for the guest's bank; any other status is final. */
export const isWaiting = (status: string | undefined) => !status || status === 'pending';
