import type { Point } from '@pms/api/outline';
import { cn } from 'erxes-ui';
import type { ButtonHTMLAttributes, KeyboardEvent, PointerEvent } from 'react';
import { useTranslation } from 'react-i18next';
import { usePixel } from '@/restaurant/components/floor/usePixel.ts';
import { removes, stepOf } from './box.ts';
import type { Start } from './BoxMark.tsx';
import type { Editor } from './useEditor.ts';

/** A round handle's click and keyboard target: a native button over it, as a table has. */
const HandleButton = ({
  point,
  radius,
  label,
  className,
  ...props
}: {
  point: Point;
  radius: number;
  label: string;
} & ButtonHTMLAttributes<HTMLButtonElement>) => (
  <foreignObject x={point.x - radius} y={point.y - radius} width={radius * 2} height={radius * 2}>
    <button
      type="button"
      aria-label={label}
      className={cn('block size-full rounded-full outline-none', className)}
      {...props}
    />
  </foreignObject>
);

/** A corner of the room: dragged on the grid, moved by the arrow keys, removed by Delete. */
const Corner = ({
  editor,
  point,
  index,
  start,
}: {
  editor: Editor;
  point: Point;
  index: number;
  start: Start;
}) => {
  const { t } = useTranslation('pms');
  const pixel = usePixel();
  const selection = editor.selection;
  const picked = selection?.kind === 'corner' && selection.index === index;
  const radius = (picked ? 8 : 6) * pixel;
  const pick = () => editor.select({ kind: 'corner', index });

  const onKeyDown = (event: KeyboardEvent) => {
    const step = stepOf(event);

    if (step) editor.moveCorner(index, { x: point.x + step.x, y: point.y + step.y });
    else if (removes(event)) editor.removeCorner(index);
    else return;

    event.preventDefault();
  };

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    pick();
    start(event, ({ at }) => editor.moveCorner(index, at));
  };

  return (
    <g className="group/corner">
      <circle
        cx={point.x}
        cy={point.y}
        r={radius}
        strokeWidth={2}
        vectorEffect="non-scaling-stroke"
        className={cn(
          'pointer-events-none stroke-primary group-focus-within/corner:stroke-ring',
          picked ? 'fill-primary' : 'fill-background',
        )}
      />
      <HandleButton
        point={point}
        radius={radius}
        label={t('corner-at', 'Corner at {{x}}, {{y}}', { x: point.x, y: point.y })}
        aria-pressed={picked}
        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown Delete"
        className="cursor-move"
        onFocus={pick}
        onKeyDown={onKeyDown}
        onPointerDown={onPointerDown}
      />
    </g>
  );
};

/** The "+" on a wall's middle: a press adds a corner there and drags it at once. */
const WallSplit = ({
  editor,
  from,
  to,
  wall,
  start,
}: {
  editor: Editor;
  from: Point;
  to: Point;
  wall: number;
  start: Start;
}) => {
  const { t } = useTranslation('pms');
  const pixel = usePixel();
  const middle = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 };
  const [radius, arm] = [6 * pixel, 3.5 * pixel];

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    const index = editor.addCorner(wall);

    if (index !== null) start(event, ({ at }) => editor.moveCorner(index, at));
  };

  return (
    <g className="group/split">
      <circle
        cx={middle.x}
        cy={middle.y}
        r={radius}
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
        className="pointer-events-none fill-background stroke-muted-foreground group-hover/split:stroke-primary group-focus-within/split:stroke-ring"
      />
      <path
        d={`M ${middle.x - arm} ${middle.y} H ${middle.x + arm} M ${middle.x} ${middle.y - arm} V ${middle.y + arm}`}
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
        className="pointer-events-none stroke-muted-foreground group-hover/split:stroke-primary"
      />
      <HandleButton
        point={middle}
        radius={radius}
        label={t('add-corner', 'Add a corner here')}
        className="cursor-copy"
        onPointerDown={onPointerDown}
        onKeyDown={(event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            editor.addCorner(wall);
          }
        }}
      />
    </g>
  );
};

/** Every corner's handle, and a "+" on each wall's middle that adds one there. */
export const WallHandles = ({ editor, start }: { editor: Editor; start: Start }) => {
  const outline = editor.draft.outline;

  return (
    <g>
      {outline.map((from, wall) => (
        <WallSplit
          // A wall is known by the corner it starts from.
          key={from.key}
          editor={editor}
          from={from}
          to={outline[(wall + 1) % outline.length] ?? from}
          wall={wall}
          start={start}
        />
      ))}
      {outline.map((point, index) => (
        <Corner key={point.key} editor={editor} point={point} index={index} start={start} />
      ))}
    </g>
  );
};
