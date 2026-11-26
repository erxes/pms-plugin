import { cn } from 'erxes-ui';
import type { KeyboardEvent, PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { centreOf } from '@/restaurant/components/floor/geometry.ts';
import {
  TableButton,
  TableLabel,
  TableOutline,
} from '@/restaurant/components/floor/TableShapes.tsx';
import { usePixel } from '@/restaurant/components/floor/usePixel.ts';
import type { DraftTable } from './draft.ts';
import type { Editor } from './useEditor.ts';
import type { DragAt, useDrag } from './useDrag.ts';

export type Start = ReturnType<typeof useDrag>['start'];

/** A table's or fixture's box: where it stands, its size and turn. */
type Box = Pick<DraftTable, 'x' | 'y' | 'width' | 'height' | 'rotation'>;

/** Arrow keys move the focused table or corner a unit, or five with Shift. */
const STEPS = new Map<string, [number, number]>([
  ['ArrowLeft', [-1, 0]],
  ['ArrowRight', [1, 0]],
  ['ArrowUp', [0, -1]],
  ['ArrowDown', [0, 1]],
]);

export const stepOf = (event: KeyboardEvent) => {
  const step = STEPS.get(event.key);
  const size = event.shiftKey ? 5 : 1;

  return step ? { x: step[0] * size, y: step[1] * size } : null;
};

export const removes = (event: KeyboardEvent) =>
  event.key === 'Delete' || event.key === 'Backspace';

/** What a key does to the focused table or fixture: move, turn (R, Shift+R back) or remove it. */
export const keyed = <T extends Box>(table: T, event: KeyboardEvent): T | 'remove' | null => {
  const step = stepOf(event);

  if (step) return { ...table, x: table.x + step.x, y: table.y + step.y };

  if (event.key === 'r' || event.key === 'R') {
    return { ...table, rotation: table.rotation + (event.key === 'R' ? -15 : 15) };
  }

  return removes(event) ? 'remove' : null;
};

/** The box pulled by its corner handle: the pull, turned back, grows its own sides. */
const resizedBy = <T extends Box>(table: T, { at, from }: DragAt): T => {
  const angle = (-table.rotation * Math.PI) / 180;
  const [dx, dy] = [at.x - from.x, at.y - from.y];

  return {
    ...table,
    width: table.width + dx * Math.cos(angle) - dy * Math.sin(angle),
    height: table.height + dx * Math.sin(angle) + dy * Math.cos(angle),
  };
};

/** The box turned toward the pointer: its knob sits above it, so straight up is 0°. */
const turnedBy = <T extends Box>(table: T, { at }: DragAt): T => {
  const { cx, cy } = centreOf(table);
  const degrees = (Math.atan2(at.y - cy, at.x - cx) * 180) / Math.PI + 90;

  return { ...table, rotation: Math.round(degrees / 15) * 15 };
};

/** The picked box's handles, turned with it: its corner sizes it, the knob above turns it. */
export const Handles = <T extends Box>({
  table,
  onChange,
  start,
}: {
  table: T;
  onChange: (next: T) => void;
  start: Start;
}) => {
  const pixel = usePixel();
  const { cx, cy } = centreOf(table);
  const [knob, square, stem] = [7 * pixel, 10 * pixel, 18 * pixel];

  return (
    <g transform={`rotate(${table.rotation} ${cx} ${cy})`}>
      <line
        x1={cx}
        y1={table.y}
        x2={cx}
        y2={table.y - stem}
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
        className="pointer-events-none stroke-primary"
      />
      <circle
        cx={cx}
        cy={table.y - stem - knob}
        r={knob}
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
        className="cursor-grab fill-background stroke-primary"
        onPointerDown={(event) => start(event, (drag) => onChange(turnedBy(table, drag)))}
      />
      <rect
        x={table.x + table.width - square / 2}
        y={table.y + table.height - square / 2}
        width={square}
        height={square}
        rx={2 * pixel}
        className="cursor-nwse-resize fill-primary"
        onPointerDown={(event) => start(event, (drag) => onChange(resizedBy(table, drag)))}
      />
    </g>
  );
};

/** A table: picked by a press or focus, dragged, and moved by the keys. */
export const EditableTable = ({
  editor,
  table,
  start,
}: {
  editor: Editor;
  table: DraftTable;
  start: Start;
}) => {
  const { t } = useTranslation('pms');
  const selection = editor.selection;
  const picked = selection?.kind === 'table' && selection.key === table.key;
  const outside = editor.outside.has(table.key);
  const pick = () => editor.select({ kind: 'table', key: table.key });

  const onKeyDown = (event: KeyboardEvent) => {
    const next = keyed(table, event);

    if (!next) return;

    event.preventDefault();

    if (next === 'remove') editor.removeTable(table.key);
    else editor.changeTable(next);
  };

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    pick();
    start(event, ({ at, from }) =>
      editor.changeTable({ ...table, x: table.x + at.x - from.x, y: table.y + at.y - from.y }),
    );
  };

  return (
    <g className="group" strokeDasharray={outside ? '4 3' : undefined}>
      <TableOutline
        table={table}
        className={cn(
          outside && 'fill-destructive/10 stroke-destructive',
          !outside && 'fill-card',
          !outside && (picked ? 'stroke-primary' : 'stroke-muted-foreground'),
          'group-focus-within:stroke-ring',
        )}
      />
      <TableLabel
        table={table}
        label={table.name}
        className={cn(outside && 'fill-destructive-text')}
      />
      <TableButton
        table={table}
        label={t('edit-table', '{{name}}, {{seats}} seats', {
          name: table.name,
          seats: table.seats,
        })}
        aria-pressed={picked}
        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown R Delete"
        className="block size-full cursor-move rounded-none outline-none"
        onFocus={pick}
        onPointerDown={onPointerDown}
        onKeyDown={onKeyDown}
      />
      {picked && <Handles table={table} onChange={editor.changeTable} start={start} />}
    </g>
  );
};
