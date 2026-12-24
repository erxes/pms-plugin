import type { Landmark } from '@/sitePlan/types.ts';
import { crownPath, linePath, scatterOf, shoreOf, smoothPath } from '@/sitePlan/utils/shapes.ts';

/** A landmark about (0, 0), lying along x: `length` is its longer side. */
interface Lying {
  id: string;
  length: number;
  breadth: number;
}

/** Turns a drawing made along x onto the box's longer side. */
const lying = ({ id, width, height }: Landmark): Lying & { turn: string } => ({
  id,
  length: Math.max(width, height),
  breadth: Math.min(width, height),
  turn: width >= height ? '' : 'rotate(90)',
});

/** A river or lake with a sandy shore, a lighter shallow and a few ripples. */
export const Water = ({ landmark }: { landmark: Landmark }) => {
  const { id, length, breadth, turn } = lying(landmark);
  const random = scatterOf(id);
  const shore = shoreOf(length, breadth, random);
  const ripples = Math.min(24, Math.max(2, Math.round((length * breadth) / 22)));

  return (
    <g transform={turn}>
      <path
        d={shore}
        strokeWidth={0.9}
        strokeLinejoin="round"
        className="fill-track stroke-track dark:fill-track-night dark:stroke-track-night"
      />
      <path d={shore} className="fill-river dark:fill-river-night" />
      <path d={shore} strokeWidth={0.3} className="fill-none stroke-felt/60 dark:stroke-felt/15" />
      {Array.from({ length: ripples }, (_, index) => {
        const x = ((index + 0.2 + random(index + 40) * 0.6) / ripples - 0.5) * length * 0.92;
        const y = (random(index + 80) - 0.5) * breadth * 0.7;

        // The river's name lies in the middle.
        if (Math.abs(x) < landmark.label.length * 0.6 + 1) return null;

        return (
          <path
            key={index}
            d={`M ${x - 0.8} ${y} q 0.4 -0.3 0.8 0 t 0.8 0`}
            strokeWidth={0.12}
            strokeLinecap="round"
            className="fill-none stroke-felt/80 dark:stroke-felt/25"
          />
        );
      })}
    </g>
  );
};

/** A gravel track. Its round ends join it to the next one. */
export const Road = ({ landmark }: { landmark: Landmark }) => {
  const { id, length, breadth, turn } = lying(landmark);
  const random = scatterOf(id);
  const pebbles = Math.min(60, Math.round((length * breadth) / 2));

  return (
    <g transform={turn}>
      <path
        d={`M ${-length / 2} 0 H ${length / 2}`}
        strokeWidth={breadth}
        strokeLinecap="round"
        className="stroke-track dark:stroke-track-night"
      />
      {Array.from({ length: pebbles }, (_, index) => (
        <circle
          key={index}
          cx={((index + random(index)) / pebbles - 0.5) * length}
          cy={(random(index + 100) - 0.5) * breadth * 0.8}
          r={0.06 + random(index + 200) * 0.07}
          className="fill-rut dark:fill-rut-night"
        />
      ))}
    </g>
  );
};

const LEAFY = smoothPath(crownPath(7, 0.84));
const PINE = linePath(crownPath(9, 0.66));

/** A small wood: leafy trees and pines, no two alike, about one to every 2.5 square units. */
export const Trees = ({ landmark }: { landmark: Landmark }) => {
  const { id, width, height } = landmark;
  const random = scatterOf(id);
  const columns = Math.max(1, Math.min(14, Math.round(width / 1.6)));
  const rows = Math.max(1, Math.min(14, Math.round(height / 1.6)));
  const [across, down] = [width / columns, height / rows];

  return Array.from({ length: columns * rows }, (_, index) => {
    const x = ((index % columns) + 0.5 + (random(index) - 0.5) * 0.7) * across - width / 2;

    const y =
      (Math.floor(index / columns) + 0.5 + (random(index + 300) - 0.5) * 0.7) * down - height / 2;

    const size = Math.min(across, down) * (0.5 + random(index + 600) * 0.28);
    const pine = random(index + 900) < 0.35;
    const crown = pine ? PINE : LEAFY;

    return (
      <g
        key={index}
        transform={`translate(${x} ${y}) scale(${size}) rotate(${random(index + 1200) * 360})`}
      >
        <path d={crown} transform="scale(1.12)" className="fill-ink/15" />
        <path
          d={crown}
          className={pine ? 'fill-pine dark:fill-pine-night' : 'fill-leaf dark:fill-leaf-night'}
        />
        <path
          d={crown}
          transform="scale(0.58)"
          className={
            pine ? 'fill-leaf dark:fill-leaf-night' : 'fill-leaf-light dark:fill-leaf-light-night'
          }
        />
      </g>
    );
  });
};

/** A marked-out part of the land, such as a playground. */
export const Area = ({ landmark: { width, height } }: { landmark: Landmark }) => (
  <rect
    x={-width / 2}
    y={-height / 2}
    width={width}
    height={height}
    rx={1}
    strokeWidth={1.5}
    strokeDasharray="6 4"
    vectorEffect="non-scaling-stroke"
    className="fill-tuft/35 stroke-leaf dark:fill-tuft-night/50 dark:stroke-leaf-night"
  />
);
