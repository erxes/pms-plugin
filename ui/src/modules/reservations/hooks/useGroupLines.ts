import { useCallback, useState } from 'react';
import type { DraftLine, GroupQuote, LineChange } from '@/reservations/types/groups.ts';
import type { RoomPlan } from '@/reservations/utils/groupRoomPlan.ts';
import { groupTotalsOf } from '@/reservations/utils/groupLines.ts';
import { withoutRoom } from '@/rooms/utils/lostRoom.ts';

const draftLine = (plan: RoomPlan): DraftLine => ({
  ...plan,
  id: crypto.randomUUID(),
  children: 0,
});

/** The group's room-type lines being drafted, with each line's price as its rate reports it. */
export const useGroupLines = () => {
  const [lines, setLines] = useState<DraftLine[]>([]);
  const [quotes, setQuotes] = useState<Record<string, GroupQuote | undefined>>({});

  const quote = useCallback((id: string, next?: GroupQuote) => {
    setQuotes((now) => ({ ...now, [id]: next }));
    // A room named for one type is let go when the line moves to another.
    setLines((current) =>
      current.map((line) =>
        line.id === id && line.roomId && next && next.roomTypeId !== line.roomTypeId
          ? { ...line, roomId: null }
          : line,
      ),
    );
  }, []);

  return {
    lines,
    quotes,
    quote,
    totals: groupTotalsOf(lines),
    setPlan: (plan: RoomPlan[]) => setLines(plan.map(draftLine)),
    add: () => setLines((current) => [...current, draftLine({ adults: 2, quantity: 1 })]),
    /** Lets go of a room another desk took, keeping every other choice of the draft. */
    release: (roomId: string) => setLines((current) => withoutRoom(current, roomId)),
    remove: (id: string) => setLines((current) => current.filter((line) => line.id !== id)),
    change: (id: string, change: LineChange) =>
      setLines((current) =>
        current.map((line) => (line.id === id ? { ...line, ...change } : line)),
      ),
  };
};

export type GroupLines = ReturnType<typeof useGroupLines>;
