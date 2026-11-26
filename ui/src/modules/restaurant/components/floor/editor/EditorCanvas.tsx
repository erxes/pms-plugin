import type { PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { Room } from '@/restaurant/components/floor/Room.tsx';
import { FixtureMarks } from './FixtureMarks.tsx';
import { EditableTable } from './TableMarks.tsx';
import type { Editor } from './useEditor.ts';
import { pointIn, useDrag } from './useDrag.ts';
import { WallHandles } from './WallHandles.tsx';

/**
 * The drawing board: the room and its tables from above, fitted to its box. A table or fixture
 * is dragged, sized by its corner and turned by its knob, and the room's corners drag too, all
 * at once. The wheel zooms at the pointer, and dragging the empty floor pans.
 */
export const EditorCanvas = ({ editor }: { editor: Editor }) => {
  const { t } = useTranslation('pms');
  const { start, events } = useDrag();
  const { draft, view } = editor;

  // A press on the empty floor lets go of what was picked; a drag moves the view.
  const pan = (event: PointerEvent<SVGSVGElement>) => {
    const matrix = event.currentTarget.getScreenCTM();
    const from = view.view;

    if (!matrix) return;

    start(
      event,
      ({ moved }) =>
        view.panTo({ ...from, x: from.x - moved.x / matrix.a, y: from.y - moved.y / matrix.d }),
      (moved) => {
        if (!moved) editor.select(null);
      },
    );
  };

  // The wheel zooms here instead of scrolling the page, so its listener can't be passive.
  const wheel = (box: HTMLDivElement | null) => {
    if (!box) return;

    const onWheel = (event: WheelEvent) => {
      const svg = box.querySelector('svg');
      const at = svg ? pointIn(svg, event) : null;

      if (!at) return;

      event.preventDefault();
      view.zoomAt(Math.exp(event.deltaY * 0.0015), at);
    };

    box.addEventListener('wheel', onWheel, { passive: false });

    return () => box.removeEventListener('wheel', onWheel);
  };

  return (
    <div ref={wheel} className="size-full">
      <Room
        outline={draft.outline}
        view={view.view}
        plan={draft}
        label={t('floor-of', 'Floor plan of {{hall}}', { hall: draft.name })}
        invalid={editor.problem?.kind === 'outline'}
        onPointerDown={pan}
        onKeyDown={(event) => {
          if (event.key === 'Escape') editor.select(null);
        }}
        {...events}
      >
        <FixtureMarks editor={editor} start={start} />
        {draft.tables.map((table) => (
          <EditableTable key={table.key} editor={editor} table={table} start={start} />
        ))}
        <WallHandles editor={editor} start={start} />
      </Room>
    </div>
  );
};
