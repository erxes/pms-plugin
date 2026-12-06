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
