import { useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { AddRow } from '~/components/RecordRows.tsx';
import { useAccess } from '~/lib/access.tsx';
import { RECORDS } from '~/lib/records.ts';
import { useBlockBars } from '@/calendar/hooks/useBlockBars.ts';
import { useHoldBars } from '@/calendar/hooks/useHoldBars.ts';
import type { CalendarRoomTypeProps } from '@/calendar/types/grid.ts';
import { reservationBars } from '@/calendar/utils/reservationBars.ts';
import { CalendarRoomRow } from './CalendarRoomRow.tsx';
import { CalendarRow } from './CalendarRow.tsx';
import { CalendarTypeRow } from './CalendarTypeRow.tsx';

export const CalendarRoomTypeRows = ({ view, roomType }: CalendarRoomTypeProps) => {
  const { t } = useTranslation('pms');
  const format = useFormat();
  const { can } = useAccess();
  const blockBars = useBlockBars(view);
  const holds = useHoldBars(view, roomType.id);
  const rooms = view.grid.rooms.filter((room) => room.roomTypeId === roomType.id);
  const waiting = reservationBars(view, null, roomType.id);
  const cssVariables: Record<`--${string}`, string> = { '--lanes': '1' };

  return (
    <>
      <CalendarTypeRow view={view} roomType={roomType} />
      {rooms.map((room) => (
        <CalendarRoomRow
          key={room.id}
          view={view}
          room={room}
          bars={[...reservationBars(view, room.id, roomType.id), ...blockBars(room.id)]}
        />
      ))}
      {!rooms.length && (
        <div className="pms-calendar border-t" style={cssVariables}>
          <div className="pms-label sticky left-0 z-20 border-r bg-background" />
          <div className="pms-across flex flex-wrap items-center gap-2 px-3 py-1.5">
            <span className="text-xs text-muted-foreground">
              {t('calendar-no-rooms-of-type', 'No rooms of this type yet.')}
            </span>
            {can('pms.room.manage') && (
              <AddRow
                recordType={RECORDS.room.type}
                defaults={{ propertyId: roomType.propertyId, roomTypeId: roomType.id }}
              >
                {t('New room')}
              </AddRow>
            )}
          </div>
        </div>
      )}
      {waiting.length > 0 && (
        <CalendarRow
          label={
            <span className="truncate text-xs text-muted-foreground">
              {t('Unassigned')} ({format.number(waiting.length)})
            </span>
          }
          columns={view.columns}
          bars={waiting}
          drag={view.drag}
        />
      )}
      {holds.length > 0 && (
        <CalendarRow
          label={
            <span className="truncate text-xs text-muted-foreground">{t('Temporary holds')}</span>
          }
          columns={view.columns}
          bars={holds}
        />
      )}
    </>
  );
};
