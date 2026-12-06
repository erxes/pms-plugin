import { depositOf } from '@pms/api/deposit';
import type { GroupQuote } from '@/reservations/components/groups/GroupRate.tsx';

/**
 * Each priced line's rate-plan deposit, rounded per room as the API rounds one booking's and
 * taken once per room of the line, and their sum.
 */
export const depositSuggestion = (
  lines: { id: string; quantity: number }[],
  quotes: Record<
    string,
    Pick<GroupQuote, 'roomType' | 'ratePlan' | 'amount' | 'depositPercent'> | undefined
  >,
) => {
  const shares = lines.flatMap(({ id, quantity }) => {
    const quote = quotes[id];

    return quote
      ? [
          {
            id,
            label: `${quote.roomType} · ${quote.ratePlan}`,
            quantity,
            total: quote.amount * quantity,
            deposit: depositOf(quote.amount, quote.depositPercent) * quantity,
          },
        ]
      : [];
  });

  return { total: shares.reduce((sum, share) => sum + share.deposit, 0), shares };
};

/** The statuses of a room the group still has booked or staying: the API takes a deposit only then. */
const LIVE = new Set(['pending', 'confirmed', 'checked_in']);

/**
 * What the group panel offers for the deposit: Require when there is none and Edit when there is
 * one, both only while a room is still booked or staying; Remove whenever there is one; Record
 * deposit only while the master folio is open (`closed` says why it is not). Require is left out
 * while the API would refuse to open the master folio, and `blocked` says why.
 */
export const groupDepositActions = (
  {
    required,
    master,
    rooms,
    requireBlocked,
  }: {
    required: number | null;
    master: { status: string } | null;
    rooms: { status: string }[];
    requireBlocked: 'checked_in' | 'room_folio_paid' | null;
  },
  may: { manage: boolean; pay: boolean },
) => {
  const set = required !== null;
  const pays = set && may.pay;
  const live = rooms.some((room) => LIVE.has(room.status));
  const offered = !set && may.manage && live;

  return {
    require: offered && requireBlocked === null,
    blocked: offered ? requireBlocked : null,
    edit: set && may.manage && live,
    remove: set && may.manage,
    record: pays && master?.status === 'open',
    closed: pays && master?.status === 'closed',
  };
};
