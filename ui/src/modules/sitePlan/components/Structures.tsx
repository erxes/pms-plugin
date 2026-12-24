import type { Landmark } from '@/sitePlan/types.ts';

/** A building's hipped roof: four slopes, each in its own light. */
export const Building = ({ landmark: { width, height } }: { landmark: Landmark }) => {
  const [w, h] = [width / 2, height / 2];
  const hip = Math.min(w, h);
  const [rx, ry] = [w - hip, h - hip];

  return (
    <>
      <rect
        x={-w}
        y={-h}
        width={width}
        height={height}
        className="fill-felt dark:fill-felt-night"
      />
      <g transform={`scale(${1 - 0.15 / w} ${1 - 0.15 / h})`}>
        <rect
          x={-w}
          y={-h}
          width={width}
          height={height}
          className="fill-slate-roof dark:fill-slate-roof-night"
        />
        <path d={`M ${-w} ${-h} H ${w} L ${rx} ${-ry} H ${-rx} Z`} className="fill-felt/20" />
        <path d={`M ${w} ${-h} V ${h} L ${rx} ${ry} V ${-ry} Z`} className="fill-ink/10" />
        <path d={`M ${-w} ${h} H ${w} L ${rx} ${ry} H ${-rx} Z`} className="fill-ink/20" />
        <path
          d={`M ${-w} ${-h} L ${-rx} ${-ry} L ${rx} ${ry} L ${w} ${h} M ${w} ${-h} L ${rx} ${-ry} M ${-w} ${h} L ${-rx} ${ry}`}
          strokeWidth={0.1}
          className="fill-none stroke-felt/60"
        />
      </g>
    </>
  );
};

/** A car park: a bay every 2.5 units, on both sides when it is deep enough. */
export const Parking = ({ landmark: { width, height } }: { landmark: Landmark }) => {
  const wide = width >= height;
  const [length, breadth] = wide ? [width, height] : [height, width];
  const bays = Math.max(1, Math.round(length / 2.5));
  const deep = breadth >= 4 ? breadth * 0.3 : breadth * 0.6;

  const bay = Array.from({ length: bays + 1 }, (_, index) => {
    const x = (index / bays - 0.5) * (length - 0.8);
    const far = breadth >= 4 ? ` M ${x} ${breadth / 2 - 0.3} v ${-deep}` : '';

    return `M ${x} ${-breadth / 2 + 0.3} v ${deep}${far}`;
  });

  return (
    <g transform={wide ? '' : 'rotate(90)'}>
      <rect
        x={-length / 2}
        y={-breadth / 2}
        width={length}
        height={breadth}
        rx={0.5}
        className="fill-asphalt dark:fill-asphalt-night"
      />
      <path d={bay.join(' ')} strokeWidth={0.12} className="stroke-felt/85 dark:stroke-felt/50" />
    </g>
  );
};

/** Two gateposts and the beam between them. */
export const Gate = ({ landmark: { width, height } }: { landmark: Landmark }) => {
  const wide = width >= height;
  const half = Math.max(width, height) / 2;
  const post = Math.min(1, Math.min(width, height));

  return (
    <g transform={wide ? '' : 'rotate(90)'}>
      <path d={`M ${-half} 0 H ${half}`} strokeWidth={post * 0.35} className="stroke-wood" />
      {[-half, half - post].map((x) => (
        <g key={x}>
          <rect x={x} y={-post / 2} width={post} height={post} rx={0.12} className="fill-wood" />
          <rect
            x={x + post * 0.25}
            y={-post * 0.25}
            width={post * 0.5}
            height={post * 0.5}
            className="fill-felt/40"
          />
        </g>
      ))}
    </g>
  );
};

/** A ring of stones around crossed logs and a flame. */
export const Campfire = ({ landmark: { width, height } }: { landmark: Landmark }) => (
  <g transform={`scale(${width / 2} ${height / 2})`}>
    <circle r={0.74} className="fill-ink/25" />
    <path
      d="M -0.5 -0.34 L 0.5 0.34 M 0.5 -0.34 L -0.5 0.34"
      strokeWidth={0.2}
      strokeLinecap="round"
      className="stroke-wood"
    />
    <path
      d="M 0 -0.62 C 0.12 -0.3 0.42 -0.16 0.36 0.16 C 0.32 0.4 -0.32 0.4 -0.36 0.16 C -0.4 -0.06 -0.14 -0.2 0 -0.62 Z"
      className="fill-ember"
    />
    <path
      d="M 0 -0.2 C 0.08 0 0.2 0.04 0.17 0.18 C 0.14 0.32 -0.14 0.32 -0.17 0.18 C -0.2 0.04 -0.06 0 0 -0.2 Z"
      className="fill-flame"
    />
    {Array.from({ length: 9 }, (_, index) => {
      const angle = (index * Math.PI * 2) / 9;

      return (
        <circle
          key={index}
          cx={Math.cos(angle) * 0.82}
          cy={Math.sin(angle) * 0.82}
          r={0.2}
          className="fill-stone"
        />
      );
    })}
  </g>
);
