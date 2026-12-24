import { rectangle } from '@pms/api/outline';
import { useTranslation } from 'react-i18next';
import { PlanBoard } from '@/restaurant/components/floor/editor/PlanBoard.tsx';
import { BoxControl, PickedFrame } from '@/restaurant/components/floor/editor/BoxMark.tsx';
import type { SiteEditor } from '@/sitePlan/hooks/useSiteEditor.ts';
import { layered } from '@/sitePlan/utils/draft.ts';
import { HouseFigure } from './HouseFigure.tsx';
import { Landmarks, useLandmarkNames } from './Landmarks.tsx';
import { Ground } from './Ground.tsx';

/** The land on the drawing board: each landmark and room to drag, size and turn. */
export const SiteCanvas = ({
  editor,
  numbers,
}: {
  editor: SiteEditor;
  /** Each room's number, by its id. */
  numbers: Map<string, string>;
}) => {
  const { t } = useTranslation('pms');
  const names = useLandmarkNames();
  const { draft, selection } = editor;

  return (
    <PlanBoard
      view={editor.view}
      plan={draft}
      outline={rectangle(draft.width, draft.depth)}
      label={t('site-board', 'Site plan drawing board')}
      ground={<Ground width={draft.width} depth={draft.depth} />}
      onUnpick={() => editor.select(null)}
    >
      {(start) => (
        <>
          <Landmarks landmarks={draft.landmarks} land={draft} />
          {layered(draft.landmarks).map((landmark) => {
            const picked = selection?.kind === 'landmark' && selection.id === landmark.id;

            return (
              <g key={landmark.id}>
                {picked && <PickedFrame box={landmark} />}
                <BoxControl
                  box={landmark}
                  label={`${names[landmark.kind]} ${landmark.label}`.trim()}
                  picked={picked}
                  start={start}
                  onPick={() => editor.select({ kind: 'landmark', id: landmark.id })}
                  onChange={editor.changeLandmark}
                  onRemove={() => editor.removeLandmark(landmark.id)}
                />
              </g>
            );
          })}
          {draft.places.map((house) => {
            const picked = selection?.kind === 'house' && selection.roomId === house.roomId;
            const number = numbers.get(house.roomId) ?? '';

            return (
              <g key={house.roomId}>
                <HouseFigure
                  house={house}
                  number={number}
                  roof={picked ? 'fill-primary' : 'fill-stone'}
                />
                {picked && <PickedFrame box={house} />}
                <BoxControl
                  box={house}
                  label={t('site-room', 'Room {{number}}', { number })}
                  picked={picked}
                  start={start}
                  onPick={() => editor.select({ kind: 'house', roomId: house.roomId })}
                  onChange={editor.changeHouse}
                  onRemove={() => editor.removeHouse(house.roomId)}
                />
              </g>
            );
          })}
        </>
      )}
    </PlanBoard>
  );
};
