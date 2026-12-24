import type { ComponentType } from 'react';
import { useTranslation } from 'react-i18next';
import { centreOf } from '@/restaurant/components/floor/geometry.ts';
import { usePixel } from '@/restaurant/components/floor/usePixel.ts';
import type { Landmark, LandmarkKind } from '@/sitePlan/types.ts';
import { layered } from '@/sitePlan/utils/draft.ts';
import { NamePlate } from './NamePlate.tsx';
import { Building, Campfire, Gate, Parking } from './Structures.tsx';
import { Area, Road, Trees, Water } from './Terrain.tsx';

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

/** Each kind's drawing about (0, 0). Text is only its caption. */
const FIGURES: Record<LandmarkKind, ComponentType<{ landmark: Landmark }> | null> = {
  building: Building,
  gate: Gate,
  parking: Parking,
  campfire: Campfire,
  trees: Trees,
  water: Water,
  road: Road,
  area: Area,
  text: null,
};

/** Kinds that need their name to be told apart; the others show only a name staff typed. */
const NAMED: ReadonlySet<LandmarkKind> = new Set(['building', 'parking', 'area', 'text']);

/** Small kinds, named under the drawing instead of on it. */
const SMALL: ReadonlySet<LandmarkKind> = new Set(['gate', 'campfire', 'trees']);

/** Kinds named on a plate in their middle. */
const PLATED: ReadonlySet<LandmarkKind> = new Set(['building', 'parking', 'area']);

/** The landmark's turn with its text never upside down. */
const readable = (rotation: number) =>
  rotation > 90 && rotation <= 270 ? rotation - 180 : rotation;

/** The landmark's name: on a plate, or along the land for water, roads and text. */
const Caption = ({ landmark }: { landmark: Landmark }) => {
  const names = useLandmarkNames();
  const pixel = usePixel();
  const { kind, label, y, width, height, rotation } = landmark;
  const { cx, cy } = centreOf(landmark);
  const text = label || (NAMED.has(kind) ? names[kind] : '');

  if (!text) return null;

  if (SMALL.has(kind)) return <NamePlate x={cx} y={y + height + 1} text={text} size={0.85} />;

  if (PLATED.has(kind)) {
    return <NamePlate x={cx} y={cy} text={text} size={1} />;
  }

  const water = kind === 'water';
  const upright = water && height > width * 1.5 ? 90 : 0;
  const share = kind === 'text' ? 0.8 : 0.32;
  const size = Math.max(Math.min(1.8, Math.min(width, height) * share), 11 * pixel);

  return (
    <text
      x={cx}
      y={cy}
      transform={`rotate(${readable(rotation + upright)} ${cx} ${cy})`}
      textAnchor="middle"
      dominantBaseline="central"
      fontSize={size}
      className={
        water
          ? 'fill-river-deep font-medium italic select-none dark:fill-river-deep-night'
          : 'fill-ink font-medium select-none dark:fill-felt-night'
      }
    >
      {text}
    </text>
  );
};

const LandmarkFigure = ({ landmark }: { landmark: Landmark }) => {
  const { cx, cy } = centreOf(landmark);
  const { kind, width, height, rotation } = landmark;
  const Figure = FIGURES[kind];

  if (!Figure) return null;

  return (
    <>
      {kind === 'building' && (
        <rect
          x={-width / 2}
          y={-height / 2}
          width={width}
          height={height}
          transform={`translate(${cx + 0.3} ${cy + 0.45}) rotate(${rotation})`}
          className="fill-ink/20"
        />
      )}
      <g transform={`translate(${cx} ${cy}) rotate(${rotation})`}>
        <Figure landmark={landmark} />
      </g>
    </>
  );
};

/** A plan's landmarks, under its houses. Rivers and roads run off the land at its edge. */
export const Landmarks = ({
  landmarks,
  land,
}: {
  landmarks: Landmark[];
  land: { width: number; depth: number };
}) => (
  <g aria-hidden className="pointer-events-none">
    <svg width={land.width} height={land.depth}>
      {layered(landmarks).map((landmark) => (
        <LandmarkFigure key={landmark.id} landmark={landmark} />
      ))}
    </svg>
    {landmarks.map((landmark) => (
      <Caption key={landmark.id} landmark={landmark} />
    ))}
  </g>
);
