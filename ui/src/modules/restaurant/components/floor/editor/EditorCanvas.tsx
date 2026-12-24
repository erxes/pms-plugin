import { useTranslation } from 'react-i18next';
import { PlanBoard } from './PlanBoard.tsx';
import { FixtureMarks } from './FixtureMarks.tsx';
import { EditableTable } from './TableMarks.tsx';
import type { Editor } from './useEditor.ts';
import { WallHandles } from './WallHandles.tsx';

/**
 * The hall's drawing board: the room and its tables from above. A table or fixture is dragged,
 * sized by its corner and turned by its knob, and the room's corners drag too, all at once.
 */
export const EditorCanvas = ({ editor }: { editor: Editor }) => {
  const { t } = useTranslation('pms');
  const { draft } = editor;

  return (
    <PlanBoard
      view={editor.view}
      plan={draft}
      outline={draft.outline}
      label={t('floor-of', 'Floor plan of {{hall}}', { hall: draft.name })}
      invalid={editor.problem?.kind === 'outline'}
      onUnpick={() => editor.select(null)}
    >
      {(start) => (
        <>
          <FixtureMarks editor={editor} start={start} />
          {draft.tables.map((table) => (
            <EditableTable key={table.key} editor={editor} table={table} start={start} />
          ))}
          <WallHandles editor={editor} start={start} />
        </>
      )}
    </PlanBoard>
  );
};
