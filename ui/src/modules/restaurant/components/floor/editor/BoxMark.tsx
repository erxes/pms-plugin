import type { KeyboardEvent, PointerEvent } from 'react';
import { centreOf } from '@/restaurant/components/floor/geometry.ts';
import { TableButton } from '@/restaurant/components/floor/TableShapes.tsx';
import { usePixel } from '@/restaurant/components/floor/usePixel.ts';
import { type Box, keyed } from './box.ts';
import type { DragAt, useDrag } from './useDrag.ts';

export type Start = ReturnType<typeof useDrag>['start'];

/** The box pulled by its corner handle: the pull, turned back, grows its own sides. */
const resizedBy = <T extends Box>(box: T, { at, from }: DragAt): T => {
  const angle = (-box.rotation * Math.PI) / 180;
  const [dx, dy] = [at.x - from.x, at.y - from.y];

  return {
    ...box,
    width: box.width + dx * Math.cos(angle) - dy * Math.sin(angle),
    height: box.height + dx * Math.sin(angle) + dy * Math.cos(angle),
  };
};

/** The box turned toward the pointer: its knob sits above it, so straight up is 0°. */
const turnedBy = <T extends Box>(box: T, { at }: DragAt): T => {
  const { cx, cy } = centreOf(box);
  const degrees = (Math.atan2(at.y - cy, at.x - cx) * 180) / Math.PI + 90;

  return { ...box, rotation: Math.round(degrees / 15) * 15 };
};

/** The picked box's handles, turned with it: its corner sizes it, the knob above turns it. */
const Handles = <T extends Box>({
  box,
  onChange,
  start,
}: {
  box: T;
  onChange: (next: T) => void;
  start: Start;
}) => {
  const pixel = usePixel();
  const { cx, cy } = centreOf(box);
  const [knob, square, stem] = [7 * pixel, 10 * pixel, 18 * pixel];

  return (
    <g transform={`rotate(${box.rotation} ${cx} ${cy})`}>
      <line
        x1={cx}
        y1={box.y}
        x2={cx}
        y2={box.y - stem}
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
        className="pointer-events-none stroke-primary"
      />
      <circle
        cx={cx}
        cy={box.y - stem - knob}
        r={knob}
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
        className="cursor-grab fill-background stroke-primary"
        onPointerDown={(event) => start(event, (drag) => onChange(turnedBy(box, drag)))}
      />
      <rect
        x={box.x + box.width - square / 2}
        y={box.y + box.height - square / 2}
        width={square}
        height={square}
        rx={2 * pixel}
        className="cursor-nwse-resize fill-primary"
        onPointerDown={(event) => start(event, (drag) => onChange(resizedBy(box, drag)))}
      />
    </g>
  );
};

/** The dashed frame around a picked box, turned with it. */
export const PickedFrame = ({ box }: { box: Box }) => {
  const { cx, cy } = centreOf(box);

  return (
    <rect
      x={box.x}
      y={box.y}
      width={box.width}
      height={box.height}
      transform={`rotate(${box.rotation} ${cx} ${cy})`}
      strokeWidth={1.5}
      strokeDasharray="4 3"
      vectorEffect="non-scaling-stroke"
      className="pointer-events-none fill-none stroke-primary"
    />
  );
};

/**
 * The control over a drawn box: a press or focus picks it, a drag or the arrow keys move it, R
 * turns it and Delete removes it. Picked, it shows its handles.
 */
export const BoxControl = <T extends Box>({
  box,
  label,
  picked,
  start,
  onPick,
  onChange,
  onRemove,
}: {
  box: T;
  label: string;
  picked: boolean;
  start: Start;
  onPick: () => void;
  onChange: (next: T) => void;
  onRemove: () => void;
}) => {
  const onKeyDown = (event: KeyboardEvent) => {
    const next = keyed(box, event);

    if (!next) return;

    event.preventDefault();

    if (next === 'remove') onRemove();
    else onChange(next);
  };

  const onPointerDown = (event: PointerEvent<HTMLButtonElement>) => {
    onPick();
    start(event, ({ at, from }) =>
      onChange({ ...box, x: box.x + at.x - from.x, y: box.y + at.y - from.y }),
    );
  };

  return (
    <>
      <TableButton
        table={box}
        label={label}
        aria-pressed={picked}
        aria-keyshortcuts="ArrowLeft ArrowRight ArrowUp ArrowDown R Delete"
        className="block size-full cursor-move rounded-none outline-none"
        onFocus={onPick}
        onPointerDown={onPointerDown}
        onKeyDown={onKeyDown}
      />
      {picked && <Handles box={box} onChange={onChange} start={start} />}
    </>
  );
};
