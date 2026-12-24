import { IconCopy, IconTrash } from '@tabler/icons-react';
import { Button, Input, ScrollArea, Select } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { type Box, MAX_UNITS } from '@/restaurant/components/floor/editor/box.ts';
import {
  Field,
  NumberInput,
  Section,
} from '@/restaurant/components/floor/editor/TableProperties.tsx';
import type { SiteEditor } from '@/sitePlan/hooks/useSiteEditor.ts';
import type { House, HouseKind, Landmark, SiteRoom } from '@/sitePlan/types.ts';
import { byBuilding, unplacedOf } from '@/sitePlan/utils/draft.ts';
import { useLandmarkNames } from './Landmarks.tsx';

/** Size, place and turn, in grid units and degrees. */
const BoxFields = <T extends Box>({ box, onChange }: { box: T; onChange: (box: T) => void }) => {
  const { t } = useTranslation('pms');

  const fields: { field: keyof Box; label: string; min: number; max: number }[] = [
    { field: 'width', label: t('width', 'Width'), min: 1, max: MAX_UNITS },
    { field: 'height', label: t('depth', 'Depth'), min: 1, max: MAX_UNITS },
    { field: 'x', label: t('from-left', 'From left'), min: 0, max: MAX_UNITS },
    { field: 'y', label: t('from-top', 'From top'), min: 0, max: MAX_UNITS },
    { field: 'rotation', label: t('turn', 'Turn (°)'), min: 0, max: 359 },
  ];

  return (
    <div className="grid grid-cols-2 gap-3">
      {fields.map(({ field, label, min, max }) => (
        <Field key={field} id={`site-${field}`} label={label}>
          <NumberInput
            id={`site-${field}`}
            value={box[field]}
            min={min}
            max={max}
            onChange={(value) => onChange({ ...box, [field]: value })}
          />
        </Field>
      ))}
    </div>
  );
};

const HouseFields = ({
  editor,
  house,
  room,
}: {
  editor: SiteEditor;
  house: House;
  room: SiteRoom | undefined;
}) => {
  const { t } = useTranslation('pms');

  const kinds: { value: HouseKind; label: string }[] = [
    { value: 'house', label: t('house-kind-house', 'House') },
    { value: 'ger', label: t('house-kind-ger', 'Ger') },
  ];

  return (
    <Section title={t('site-room', 'Room {{number}}', { number: room?.number ?? '' })}>
      {room && <p className="text-sm text-muted-foreground">{room.roomTypeName}</p>}
      <Field id="house-kind" label={t('house-kind', 'Drawn as')}>
        <Select
          value={house.kind}
          onValueChange={(kind: HouseKind) => editor.changeHouse({ ...house, kind })}
        >
          <Select.Trigger id="house-kind">
            <Select.Value>{kinds.find((kind) => kind.value === house.kind)?.label}</Select.Value>
          </Select.Trigger>
          <Select.Content>
            {kinds.map((kind) => (
              <Select.Item key={kind.value} value={kind.value}>
                {kind.label}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
      </Field>
      <BoxFields box={house} onChange={editor.changeHouse} />
      <Button variant="outline" onClick={() => editor.removeHouse(house.roomId)}>
        <IconTrash />
        {t('off-plan', 'Take off the plan')}
      </Button>
    </Section>
  );
};

const LandmarkFields = ({ editor, landmark }: { editor: SiteEditor; landmark: Landmark }) => {
  const { t } = useTranslation('pms');
  const names = useLandmarkNames();

  return (
    <Section title={names[landmark.kind]}>
      <Field id="landmark-label" label={t('fixture-label', 'Name on the plan')}>
        <Input
          id="landmark-label"
          maxLength={60}
          value={landmark.label}
          placeholder={names[landmark.kind]}
          onChange={(event) => editor.changeLandmark({ ...landmark, label: event.target.value })}
        />
      </Field>
      <BoxFields box={landmark} onChange={editor.changeLandmark} />
      <div className="grid grid-cols-2 gap-3">
        <Button variant="outline" onClick={() => editor.copyLandmark(landmark)}>
          <IconCopy />
          {t('copy', 'Copy')}
        </Button>
        <Button variant="outline" onClick={() => editor.removeLandmark(landmark.id)}>
          <IconTrash />
          {t('remove', 'Remove')}
        </Button>
      </div>
    </Section>
  );
};

/** The rooms still to place, by building; a press puts one on free ground. */
const Unplaced = ({
  editor,
  rooms,
  kind,
}: {
  editor: SiteEditor;
  rooms: SiteRoom[];
  kind: HouseKind;
}) => {
  const { t } = useTranslation('pms');
  const unplaced = unplacedOf(rooms, editor.draft.places);

  if (!unplaced.length) {
    return (
      <Section title={t('Rooms')}>
        <p className="text-sm text-muted-foreground">
          {t('all-placed', 'Every room is on the plan. Drag one to move it.')}
        </p>
      </Section>
    );
  }

  return (
    <Section title={t('rooms-to-place', 'Rooms to place')}>
      <p className="text-sm text-muted-foreground">
        {t('place-hint', 'Press a room to put it on the plan, then drag it where it stands.')}
      </p>
      <Button variant="outline" onClick={() => editor.placeRooms(unplaced, kind)}>
        {t('place-all', 'Place all')}
      </Button>
      {byBuilding(unplaced).map((group) => (
        <div key={group.building} className="flex flex-col gap-2">
          {group.building && (
            <h3 className="text-xs font-medium text-muted-foreground">{group.building}</h3>
          )}
          <div className="flex flex-wrap gap-2">
            {group.rooms.map((room) => (
              <Button
                key={room.id}
                variant="secondary"
                size="sm"
                aria-label={t('place-room', 'Place room {{number}}', { number: room.number })}
                onClick={() => editor.placeRooms([room], kind)}
              >
                {room.number}
              </Button>
            ))}
          </div>
        </div>
      ))}
    </Section>
  );
};

/** Beside the drawing: what is picked, or the land's size and the rooms still to place. */
export const SitePanel = ({
  editor,
  rooms,
  kind,
}: {
  editor: SiteEditor;
  rooms: SiteRoom[];
  /** What a newly placed room is drawn as. */
  kind: HouseKind;
}) => {
  const { t } = useTranslation('pms');
  const { draft, selection } = editor;

  const house =
    selection?.kind === 'house'
      ? draft.places.find((each) => each.roomId === selection.roomId)
      : undefined;

  const landmark =
    selection?.kind === 'landmark'
      ? draft.landmarks.find((each) => each.id === selection.id)
      : undefined;

  return (
    <aside className="flex h-72 shrink-0 flex-col border-t bg-background md:h-auto md:w-80 md:border-t-0 md:border-l">
      <ScrollArea className="min-h-0 flex-1">
        <div className="flex flex-col gap-6 p-4">
          {house && (
            <HouseFields
              editor={editor}
              house={house}
              room={rooms.find((room) => room.id === house.roomId)}
            />
          )}
          {landmark && <LandmarkFields editor={editor} landmark={landmark} />}
          {!house && !landmark && (
            <>
              <Unplaced editor={editor} rooms={rooms} kind={kind} />
              <Section title={t('land-size', 'Size of the land')}>
                <div className="grid grid-cols-2 gap-3">
                  <Field id="land-width" label={t('width', 'Width')}>
                    <NumberInput
                      id="land-width"
                      value={draft.width}
                      min={1}
                      max={MAX_UNITS}
                      onChange={(width) => editor.resize(width, draft.depth)}
                    />
                  </Field>
                  <Field id="land-depth" label={t('depth', 'Depth')}>
                    <NumberInput
                      id="land-depth"
                      value={draft.depth}
                      min={1}
                      max={MAX_UNITS}
                      onChange={(depth) => editor.resize(draft.width, depth)}
                    />
                  </Field>
                </div>
              </Section>
            </>
          )}
        </div>
      </ScrollArea>
    </aside>
  );
};
