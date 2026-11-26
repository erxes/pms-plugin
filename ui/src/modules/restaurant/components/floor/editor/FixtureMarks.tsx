import { cn } from 'erxes-ui';
import type { KeyboardEvent, PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import {
  FixtureFigure,
  layered,
  useFixtureNames,
} from '@/restaurant/components/floor/Fixtures.tsx';
import { TableButton } from '@/restaurant/components/floor/TableShapes.tsx';
import type { Fixture } from '@/restaurant/types.ts';
import { Handles, keyed, type Start } from './TableMarks.tsx';
import type { Editor } from './useEditor.ts';

/** A fixture: picked by a press or focus, dragged, sized, turned and keyed. */
const EditableFixture = ({
  editor,
  fixture,
  start,
}: {
  editor: Editor;
  fixture: Fixture;
  start: Start;
}) => {
  const { t } = useTranslation('pms');
  const names = useFixtureNames();
  const { selection } = editor;
  const picked = selection?.kind === 'fixture' && selection.id === fixture.id;
  const pick = () => editor.select({ kind: 'fixture', id: fixture.id });

  const onKeyDown = (event: KeyboardEvent) => {
    const next = keyed(fixture, event);

    if (!next) return;

    event.preventDefault();

    if (next === 'remove') editor.removeFixture(fixture.id);
    else editor.changeFixture(next);
  };

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    pick();
    start(event, ({ at, from }) =>
      editor.changeFixture({
        ...fixture,
        x: fixture.x + at.x - from.x,
        y: fixture.y + at.y - from.y,
      }),
    );
  };

  return (
    <g className={cn('group', picked && 'drop-shadow-sm')}>
      <FixtureFigure fixture={fixture} className={cn(picked && 'opacity-90')} />
      {picked && (
        <rect
          x={fixture.x}
          y={fixture.y}
          width={fixture.width}
          height={fixture.height}
          transform={`rotate(${fixture.rotation} ${fixture.x + fixture.width / 2} ${fixture.y + fixture.height / 2})`}
          strokeWidth={1.5}
          strokeDasharray="4 3"
          vectorEffect="non-scaling-stroke"
          className="pointer-events-none fill-none stroke-primary"
        />
      )}
      <TableButton
        table={fixture}
        label={t('edit-fixture', '{{kind}} {{label}}', {
          kind: names[fixture.kind],
          label: fixture.label,
        })}
        aria-pressed={picked}
        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown R Delete"
        className="block size-full cursor-move rounded-none outline-none"
        onFocus={pick}
        onPointerDown={onPointerDown}
        onKeyDown={onKeyDown}
      />
      {picked && <Handles table={fixture} onChange={editor.changeFixture} start={start} />}
    </g>
  );
};

/** The plan's fixtures on the drawing board, zones at the bottom, each to drag, size and turn. */
export const FixtureMarks = ({ editor, start }: { editor: Editor; start: Start }) => (
  <>
    {layered(editor.draft.fixtures).map((fixture) => (
      <EditableFixture key={fixture.id} editor={editor} fixture={fixture} start={start} />
    ))}
  </>
);
