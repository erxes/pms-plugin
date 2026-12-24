import { cn } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FIXTURE_TONES } from '@/restaurant/components/floor/Fixtures.tsx';
import { centreOf } from '@/restaurant/components/floor/geometry.ts';
import { usePixel } from '@/restaurant/components/floor/usePixel.ts';
import type { Landmark, LandmarkKind } from '@/sitePlan/types.ts';
import { layered } from '@/sitePlan/utils/draft.ts';

/** Each kind's name, shown on it until staff name it themselves. */
export const useLandmarkNames = () => {
  const { t } = useTranslation('pms');

  return {
    building: t('landmark-building', 'Building'),
    gate: t('landmark-gate', 'Gate'),
    parking: t('landmark-parking', 'Parking'),
    campfire: t('landmark-campfire', 'Campfire'),
    trees: t('landmark-trees', 'Trees'),
    water: t('landmark-water', 'Water'),
    road: t('landmark-road', 'Road'),
    area: t('landmark-area', 'Area'),
    text: t('landmark-text', 'Text'),
  } satisfies Record<LandmarkKind, string>;
};

const TONES = {
  building: FIXTURE_TONES.primary,
  gate: FIXTURE_TONES.neutral,
  parking: FIXTURE_TONES.neutral,
  campfire: FIXTURE_TONES.warning,
  trees: FIXTURE_TONES.success,
  water: FIXTURE_TONES.info,
  road: FIXTURE_TONES.neutral,
  area: FIXTURE_TONES.neutral,
  text: FIXTURE_TONES.neutral,
} as const satisfies Record<LandmarkKind, (typeof FIXTURE_TONES)[keyof typeof FIXTURE_TONES]>;

/** Kinds that read without their name. */
const PLAIN: ReadonlySet<LandmarkKind> = new Set(['trees', 'water', 'road']);

const line = { strokeWidth: 1.5, vectorEffect: 'non-scaling-stroke' } as const;

/** How many treetops stand along a side. */
const countOf = (side: number) => Math.max(1, Math.min(12, Math.round(side / 2)));

/** Treetops filling the box, about one to every two units. */
const Trees = ({ landmark: { x, y, width, height } }: { landmark: Landmark }) => {
  const [columns, rows] = [countOf(width), countOf(height)];
  const [across, down] = [width / columns, height / rows];

  return Array.from({ length: columns * rows }, (_, index) => {
    const cx = x + ((index % columns) + 0.5) * across;
    const cy = y + (Math.floor(index / columns) + 0.5) * down;

    return (
      <ellipse
        key={`${cx} ${cy}`}
        cx={cx}
        cy={cy}
        rx={across * 0.48}
        ry={down * 0.48}
        className={TONES.trees.body}
        {...line}
      />
    );
  });
};

/** A road with its middle line, along its longer side. */
const Road = ({ landmark }: { landmark: Landmark }) => {
  const { x, y, width, height } = landmark;
  const { cx, cy } = centreOf(landmark);
  const wide = width >= height;

  return (
    <>
      <rect x={x} y={y} width={width} height={height} className="fill-muted" />
      <line
        x1={wide ? x : cx}
        y1={wide ? cy : y}
        x2={wide ? x + width : cx}
        y2={wide ? cy : y + height}
        strokeDasharray="8 6"
        className="stroke-muted-foreground/60"
        {...line}
      />
    </>
  );
};

const Body = ({ landmark }: { landmark: Landmark }) => {
  const { x, y, width, height, kind } = landmark;
  const { cx, cy } = centreOf(landmark);

  switch (kind) {
    case 'text':
      return null;
    case 'trees':
      return <Trees landmark={landmark} />;
    case 'road':
      return <Road landmark={landmark} />;
    case 'campfire':
      return (
        <ellipse
          cx={cx}
          cy={cy}
          rx={width / 2}
          ry={height / 2}
          className={TONES.campfire.body}
          {...line}
        />
      );
    case 'area':
      return (
        <rect
          x={x}
          y={y}
          width={width}
          height={height}
          rx={0.6}
          strokeDasharray="6 4"
          className="fill-muted/40 stroke-muted-foreground/60"
          {...line}
        />
      );
    default:
      return (
        <rect
          x={x}
          y={y}
          width={width}
          height={height}
          rx={kind === 'water' ? Math.min(width, height) * 0.4 : 0.3}
          className={TONES[kind].body}
          {...line}
        />
      );
  }
};

/** The landmark's name: at an area's top left, else on its centre. */
const Caption = ({ landmark }: { landmark: Landmark }) => {
  const names = useLandmarkNames();
  const pixel = usePixel();
  const { kind, x, y, width, height } = landmark;
  const { cx, cy } = centreOf(landmark);
  const text = landmark.label || (PLAIN.has(kind) ? '' : names[kind]);

  const area = kind === 'area';
  const share = kind === 'text' ? 0.8 : 0.3;

  const size = area
    ? Math.max(0.9, 11 * pixel)
    : Math.max(Math.min(1.6, Math.min(width, height) * share), 10 * pixel);

  // A name staff typed always shows; a kind's own name only where it fits, at 0.6 em a letter.
  if (!text || (!landmark.label && text.length * size * 0.6 > width)) return null;

  return (
    <text
      x={area ? x + size * 0.5 : cx}
      y={area ? y + size * 1.1 : cy}
      textAnchor={area ? 'start' : 'middle'}
      dominantBaseline="central"
      fontSize={size}
      className={cn('font-medium select-none', TONES[kind].text)}
    >
      {text}
    </text>
  );
};

/** One landmark from above, turned about its centre. */
export const LandmarkFigure = ({ landmark }: { landmark: Landmark }) => {
  const { cx, cy } = centreOf(landmark);

  return (
    <g transform={`rotate(${landmark.rotation} ${cx} ${cy})`} className="pointer-events-none">
      <Body landmark={landmark} />
      <Caption landmark={landmark} />
    </g>
  );
};

/** A saved plan's landmarks, under its houses. */
export const Landmarks = ({ landmarks }: { landmarks: Landmark[] }) => (
  <g aria-hidden>
    {layered(landmarks).map((landmark) => (
      <LandmarkFigure key={landmark.id} landmark={landmark} />
    ))}
  </g>
);
