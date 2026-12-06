import { depositOf } from '@pms/api/deposit';
import type { DraftRoom } from '@/reservations/components/groups/GroupRoomDraft.tsx';
import type { GroupQuote } from '@/reservations/components/groups/GroupRate.tsx';

/** Each priced room's rate-plan deposit, rounded as the API rounds one booking's, and their sum. */
export const depositSuggestion = (
  rooms: DraftRoom[],
  quotes: Record<string, GroupQuote | undefined>,
) => {
  const shares = rooms.flatMap(({ id }) => {
    const quote = quotes[id];

    return quote
      ? [
          {
            id,
            label: `${quote.roomType} · ${quote.ratePlan}`,
            total: quote.amount,
            deposit: depositOf(quote.amount, quote.depositPercent),
          },
        ]
      : [];
  });

  return { total: shares.reduce((sum, share) => sum + share.deposit, 0), shares };
};

/**
 * What the group panel offers for the deposit: Require when there is none, Edit when there is
 * one, and Record deposit only while the master folio is open (`closed` says why it is not).
 */
export const groupDepositActions = (
  required: number | null,
  master: { status: string } | null,
  may: { manage: boolean; pay: boolean },
) => {
  const set = required !== null;
  const pays = set && may.pay;

  return {
    require: !set && may.manage,
    edit: set && may.manage,
    record: pays && master?.status === 'open',
    closed: pays && master?.status === 'closed',
  };
};
