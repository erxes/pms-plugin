import { useLabel } from '~/lib/format.ts';
import type { Bar, CalendarView } from '@/calendar/types/grid.ts';
import { spanOf } from '@/calendar/utils/lanes.ts';

export const useBlockBars = (view: CalendarView) => {
  const valueName = useLabel();

  return (roomId: string) =>
    view.grid.blocks
      .filter((block) => block.roomId === roomId)
      .flatMap((block): Bar[] => {
        const span = spanOf(
          { from: view.from, days: view.columns.length },
          block.fromDate,
          block.toDate,
        );

        const name = valueName(block.kind);

        return span
          ? [
              {
                id: block.id,
                label: block.reason || name,
                title: block.reason ? `${name}: ${block.reason}` : name,
                tone: block.kind,
                to: null,
                ...span,
              },
            ]
          : [];
      });
};
