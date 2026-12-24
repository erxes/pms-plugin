import { centreOf } from '@/restaurant/components/floor/geometry.ts';
import type { House } from '@/sitePlan/types.ts';
import { NamePlate } from './NamePlate.tsx';

const POLES = Array.from({ length: 24 }, (_, index) => {
  const angle = (index * Math.PI) / 12;
  const [x, y] = [Math.cos(angle), Math.sin(angle)];

  return `M ${x * 0.3} ${y * 0.3} L ${x * 0.86} ${y * 0.86}`;
}).join(' ');

/** What is under the pointer or has focus gets a dark rim; the map's `group` says which. */
const RIM =
  'stroke-ink/25 group-focus-within:stroke-ink group-hover:stroke-ink dark:group-focus-within:stroke-felt dark:group-hover:stroke-felt';

const rim = { strokeWidth: 1.5, vectorEffect: 'non-scaling-stroke' } as const;

/** A ger: white felt, a roof of poles that meet at the crown, and its wooden door. */
const Ger = ({ width, height, roof }: { width: number; height: number; roof: string }) => (
  <g transform={`scale(${width / 2} ${height / 2})`}>
    <rect x={-0.24} y={0.8} width={0.48} height={0.3} rx={0.05} className="fill-wood" />
    <circle r={1} className={`fill-felt dark:fill-felt-night ${RIM}`} {...rim} />
    <circle r={0.86} className={roof} />
    <path d={POLES} strokeWidth={0.035} className="stroke-felt/45" />
    <path d="M -0.24 0.99 A 1 1 0 0 0 0.24 0.99 L 0.2 0.8 H -0.2 Z" className="fill-wood" />
  </g>
);

/** A house: two slopes in tiles that meet at the ridge, and its doorstep. */
const Cabin = ({ width, height, roof }: { width: number; height: number; roof: string }) => {
  const [w, h] = [width / 2, height / 2];
  const step = Math.min(1.2, width / 3);
  const wide = width >= height;
  const [ridge, slope] = wide ? [w - 0.15, h - 0.15] : [h - 0.15, w - 0.15];
  const tiles = Math.max(2, Math.round(ridge * 2.5));

  const seams = Array.from({ length: tiles - 1 }, (_, index) => {
    const x = ((index + 1) / tiles) * ridge * 2 - ridge;

    return `M ${x} ${-slope} V ${slope}`;
  });

  return (
    <>
      <rect x={-step / 2} y={h - 0.2} width={step} height={0.55} rx={0.08} className="fill-wood" />
      <rect
        x={-w}
        y={-h}
        width={width}
        height={height}
        rx={0.15}
        className={`fill-felt dark:fill-felt-night ${RIM}`}
        {...rim}
      />
      <g transform={wide ? '' : 'rotate(-90)'}>
        <rect x={-ridge} y={-slope} width={ridge * 2} height={slope * 2} className={roof} />
        <rect x={-ridge} y={0} width={ridge * 2} height={slope} className="fill-ink/15" />
        <path d={seams.join(' ')} strokeWidth={0.05} className="stroke-felt/35" />
        <path d={`M ${-ridge} 0 H ${ridge}`} strokeWidth={0.14} className="stroke-felt/85" />
      </g>
    </>
  );
};

/** A room from above: a house or a ger, its door at the bottom, its number upright. */
export const HouseFigure = ({
  house,
  number,
  roof,
}: {
  house: House;
  number: string;
  /** The roof's fill. */
  roof: string;
}) => {
  const { cx, cy } = centreOf(house);
  const { width, height, rotation, kind } = house;
  const Dwelling = kind === 'ger' ? Ger : Cabin;

  return (
    <g className="pointer-events-none">
      <g
        transform={`translate(${cx + 0.2} ${cy + 0.3}) rotate(${rotation})`}
        className="fill-ink/20"
      >
        {kind === 'ger' ? (
          <ellipse rx={width / 2} ry={height / 2} />
        ) : (
          <rect x={-width / 2} y={-height / 2} width={width} height={height} rx={0.15} />
        )}
      </g>
      <g transform={`translate(${cx} ${cy}) rotate(${rotation})`}>
        <Dwelling width={width} height={height} roof={roof} />
      </g>
      <NamePlate x={cx} y={cy} text={number} size={Math.min(width, height) * 0.27} />
    </g>
  );
};
