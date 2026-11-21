import { cn } from 'erxes-ui';
import { roomStateFill } from '@/rooms/utils/roomStates.ts';
import { useLabel } from '~/lib/format.ts';
import type { GridRoom } from '@/calendar/types/grid.ts';

export const CalendarRoomLabel = ({ room }: { room: Pick<GridRoom, 'number' | 'state'> }) => {
  const valueName = useLabel();

  return (
    <>
      <span
        title={valueName(room.state)}
        className={cn('size-2 shrink-0 rounded-full', roomStateFill(room.state))}
      />
      <span className="truncate tabular-nums">{room.number}</span>
    </>
  );
};
