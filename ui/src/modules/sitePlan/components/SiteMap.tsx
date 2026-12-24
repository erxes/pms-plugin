import { footprintCorners, rectangle } from '@pms/api/outline';
import { cn, useFormat, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useLabel } from '~/lib/format.ts';
import { RECORDS } from '~/lib/records.ts';
import { Section } from '~/components/Section.tsx';
import { boundsOf } from '@/restaurant/components/floor/geometry.ts';
import { Room } from '@/restaurant/components/floor/Room.tsx';
import { TableButton } from '@/restaurant/components/floor/TableShapes.tsx';
import { ROOM_STATES } from '@/rooms/constants/roomOptions.ts';
import { roomStateFill } from '@/rooms/utils/roomStates.ts';
import type { SitePlan, SiteRoom } from '@/sitePlan/types.ts';
import { byBuilding, unplacedOf } from '@/sitePlan/utils/draft.ts';
import { HouseFigure } from './HouseFigure.tsx';
import { Landmarks } from './Landmarks.tsx';

/** How a room in each state is drawn, in the colours its state has everywhere. */
const STATE_LOOKS = {
  vacant_clean: 'fill-success/40 stroke-success',
  inspected: 'fill-success/15 stroke-success',
  vacant_dirty: 'fill-warning/40 stroke-warning',
  occupied: 'fill-info/40 stroke-info',
  out_of_order: 'fill-destructive/30 stroke-destructive',
  out_of_service: 'fill-warning/15 stroke-warning',
} as const satisfies Record<SiteRoom['state'], string>;

const useOpenRoom = () => {
  const { open } = useOpenRecord();

  return (id: string) => open({ contentType: RECORDS.room.type, contentId: id });
};

/** What each colour means, and how many rooms have it. */
export const StateLegend = ({ rooms }: { rooms: SiteRoom[] }) => {
  const format = useFormat();
  const valueName = useLabel();

  return (
    <ul className="flex flex-wrap gap-x-5 gap-y-2">
      {ROOM_STATES.map((state) => (
        <li key={state} className="flex items-center gap-2 text-sm">
          <span className={cn('size-2 shrink-0 rounded-full', roomStateFill(state))} />
          <span className="text-muted-foreground">{valueName(state)}</span>
          <span className="font-semibold tabular-nums">
            {format.number(rooms.filter((room) => room.state === state).length)}
          </span>
        </li>
      ))}
    </ul>
  );
};

/** The land as drawn, each room in its state's colour; a press opens the room. */
export const SiteMap = ({ plan, rooms }: { plan: SitePlan; rooms: SiteRoom[] }) => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();
  const openRoom = useOpenRoom();
  const byId = new Map(rooms.map((room) => [room.id, room]));
  const outline = rectangle(plan.width, plan.depth);
  const view = boundsOf([...outline, ...plan.places.flatMap((each) => footprintCorners(each))], 1);

  return (
    <div className="h-96 overflow-hidden rounded-lg border bg-muted/30 sm:h-120 2xl:h-160">
      <Room outline={outline} view={view} label={t('Site plan')}>
        <Landmarks landmarks={plan.landmarks} />
        {plan.places.map((house) => {
          const room = byId.get(house.roomId);

          if (!room) return null;

          return (
            <g key={house.roomId} className="group">
              <HouseFigure
                house={house}
                number={room.number}
                className={cn(
                  STATE_LOOKS[room.state],
                  'group-focus-within:stroke-foreground group-hover:stroke-foreground',
                )}
              />
              <TableButton
                table={house}
                label={`${t('site-room', 'Room {{number}}', { number: room.number })}, ${valueName(room.state)}`}
                title={`${room.number} · ${room.roomTypeName} · ${valueName(room.state)}`}
                onClick={() => openRoom(room.id)}
              />
            </g>
          );
        })}
      </Room>
    </div>
  );
};

/** Rooms with no place on the plan, as tiles by building, so none is missed. */
export const UnplacedRooms = ({ plan, rooms }: { plan: SitePlan; rooms: SiteRoom[] }) => {
  const { t } = useTranslation('pms');
  const valueName = useLabel();
  const openRoom = useOpenRoom();
  const unplaced = unplacedOf(rooms, plan.places);

  if (!unplaced.length) return null;

  return (
    <Section title={t('not-on-plan', 'Not on the plan')}>
      <div className="flex flex-col gap-4 p-4">
        {byBuilding(unplaced).map((group) => (
          <div key={group.building} className="flex flex-col gap-2">
            {group.building && <h3 className="text-sm font-medium">{group.building}</h3>}
            <ul className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-6">
              {group.rooms.map((room) => (
                <li key={room.id}>
                  <button
                    type="button"
                    className="flex w-full flex-col gap-0.5 rounded-md border px-3 py-2 text-left text-sm hover:bg-accent focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
                    onClick={() => openRoom(room.id)}
                  >
                    <span className="flex items-center gap-2 font-semibold">
                      <span
                        className={cn('size-2 shrink-0 rounded-full', roomStateFill(room.state))}
                      />
                      {room.number}
                    </span>
                    <span className="truncate text-muted-foreground">{valueName(room.state)}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        ))}
      </div>
    </Section>
  );
};
