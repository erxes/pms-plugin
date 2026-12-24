import { usePixel } from '@/restaurant/components/floor/usePixel.ts';

/** Text on a white plate about its centre: a room's number, a building's name. */
export const NamePlate = ({
  x,
  y,
  text,
  size: wanted,
}: {
  x: number;
  y: number;
  text: string;
  /** The text's size in grid units; on screen it stays readable. */
  size: number;
}) => {
  const size = Math.max(wanted, 11 * usePixel());
  const height = size * 1.5;
  const width = Math.max(height, text.length * size * 0.62 + size * 0.8);

  return (
    <>
      <rect
        x={x - width / 2}
        y={y - height / 2}
        width={width}
        height={height}
        rx={height / 2}
        className="fill-felt dark:fill-felt-night"
      />
      <text
        x={x}
        y={y}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={size}
        className="fill-ink font-semibold select-none"
      >
        {text}
      </text>
    </>
  );
};
