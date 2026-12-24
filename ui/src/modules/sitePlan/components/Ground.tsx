import { useId } from 'react';

/** Blades of grass in a 14-unit tile, far enough apart to stay in the background. */
const TUFTS = [
  [2, 3],
  [9, 1.5],
  [5.5, 7],
  [12, 6],
  [1.5, 11],
  [8.5, 12],
] as const;

/** Open steppe as far as the drawing goes, and the property's own land on it. */
export const Ground = ({ width, depth }: { width: number; depth: number }) => {
  const grass = useId();

  return (
    <>
      <defs>
        <pattern id={grass} width={14} height={14} patternUnits="userSpaceOnUse">
          {TUFTS.map(([x, y]) => (
            <path
              key={`${x} ${y}`}
              d={`M ${x} ${y} l -0.25 -0.4 M ${x} ${y} v -0.55 M ${x} ${y} l 0.25 -0.4`}
              strokeWidth={0.09}
              strokeLinecap="round"
              className="fill-none stroke-tuft dark:stroke-tuft-night"
            />
          ))}
        </pattern>
      </defs>
      <rect
        x={-1000}
        y={-1000}
        width={3000}
        height={3000}
        className="fill-steppe dark:fill-steppe-night"
      />
      <rect width={width} height={depth} className="fill-meadow dark:fill-meadow-night" />
      <rect width={width} height={depth} fill={`url(#${grass})`} />
      <rect
        width={width}
        height={depth}
        strokeWidth={1.5}
        vectorEffect="non-scaling-stroke"
        className="fill-none stroke-tuft dark:stroke-tuft-night"
      />
    </>
  );
};
