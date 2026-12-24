import { cn } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import {
  FixtureFigure,
  layered,
  useFixtureNames,
} from '@/restaurant/components/floor/Fixtures.tsx';
import type { Fixture } from '@/restaurant/types.ts';
import { BoxControl, PickedFrame, type Start } from './BoxMark.tsx';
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

  return (
    <g className={cn('group', picked && 'drop-shadow-sm')}>
      <FixtureFigure fixture={fixture} className={cn(picked && 'opacity-90')} />
      {picked && <PickedFrame box={fixture} />}
      <BoxControl
        box={fixture}
        label={t('edit-fixture', '{{kind}} {{label}}', {
          kind: names[fixture.kind],
          label: fixture.label,
        })}
        picked={picked}
        start={start}
        onPick={() => editor.select({ kind: 'fixture', id: fixture.id })}
        onChange={editor.changeFixture}
        onRemove={() => editor.removeFixture(fixture.id)}
      />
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
