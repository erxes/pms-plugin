import type { Point } from '@pms/api/outline';
import { cn } from 'erxes-ui';
import { type ComponentProps, type ReactNode, useId } from 'react';
import { boundsOf, type View, wallPath } from './geometry.ts';
import { PixelContext, usePixelSize } from './usePixel.ts';

/** The room's floor and walls, and around it the plan's grid in the editor. */
const Floor = ({
  outline,
  plan,
  invalid,
  ground,
}: {
  outline: Point[];
  plan?: { width: number; depth: number } | undefined;
  invalid: boolean;
  ground?: ReactNode;
}) => {
  const grid = useId();

  return (
    <>
      <defs>
        <pattern id={grid} width={1} height={1} patternUnits="userSpaceOnUse">
          <path d="M 1 0 L 0 0 0 1" strokeWidth={0.03} className="fill-none stroke-border" />
        </pattern>
      </defs>
      {ground ?? <path d={wallPath(outline)} className="fill-background" />}
      {plan && (
        <rect
          width={plan.width}
          height={plan.depth}
          fill={`url(#${grid})`}
          strokeDasharray="4 4"
          strokeWidth={1}
          vectorEffect="non-scaling-stroke"
          className="pointer-events-none stroke-border"
        />
      )}
      {!ground && (
        <path
          d={wallPath(outline)}
          fill="none"
          strokeWidth={3}
          strokeLinejoin="round"
          vectorEffect="non-scaling-stroke"
          className={cn(
            'pointer-events-none',
            invalid ? 'stroke-destructive' : 'stroke-muted-foreground',
          )}
        />
      )}
    </>
  );
};

/**
 * A hall from above, in its grid units: the room's floor inside its walls, and the tables in
 * it. The drawing fills its box at any size and keeps the room's proportions. The floor plan
 * editor shows the plan's grid around the room too.
 */
export const Room = ({
  outline,
  view,
  plan,
  label,
  invalid = false,
  ground,
  children,
  ...events
}: {
  outline: Point[];
  view: View;
  /** The plan's size, to draw its grid: the editor's, where corners snap to it. */
  plan?: { width: number; depth: number };
  /** What the plan shows, for screen readers. */
  label: string;
  /** The walls cross: drawn as a fault. */
  invalid?: boolean;
  /** Drawn in place of the floor and walls: a site plan's open land. */
  ground?: ReactNode;
  children: ReactNode;
} & Pick<
  ComponentProps<'svg'>,
  'onPointerDown' | 'onPointerMove' | 'onPointerUp' | 'onPointerCancel' | 'onKeyDown'
>) => {
  const { measure, pixel } = usePixelSize(view);

  return (
    <svg
      ref={measure}
      viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
      aria-label={label}
      className="size-full touch-none select-none"
      {...events}
    >
      <Floor outline={outline} plan={plan} invalid={invalid} ground={ground} />
      <PixelContext value={pixel}>{children}</PixelContext>
    </svg>
  );
};

/** A room's shape in small, for a list row or a shape button. */
export const RoomThumbnail = ({ outline, className }: { outline: Point[]; className?: string }) => {
  const box = boundsOf(outline, 0);

  return (
    <svg
      viewBox={`${box.x} ${box.y} ${box.width} ${box.height}`}
      aria-hidden
      className={cn('shrink-0 overflow-visible', className)}
    >
      <path
        d={wallPath(outline)}
        strokeWidth={1.5}
        strokeLinejoin="round"
        vectorEffect="non-scaling-stroke"
        className="fill-muted stroke-muted-foreground"
      />
    </svg>
  );
};
