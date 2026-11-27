import { cn } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { Fixture, FixtureKind, FixtureTone } from '@/restaurant/types.ts';
import { centreOf } from './geometry.ts';
import { usePixel } from './usePixel.ts';

/** Where a fixture stands and how it looks: a saved one, or one being drawn. */
export type DrawnFixture = Pick<
  Fixture,
  'kind' | 'x' | 'y' | 'width' | 'height' | 'rotation' | 'label' | 'tone'
>;

/** Each tone's fill and outline, from the theme. */
export const FIXTURE_TONES = {
  neutral: {
    body: 'fill-muted stroke-muted-foreground',
    text: 'fill-muted-foreground',
    swatch: 'bg-muted border-muted-foreground',
  },
  info: {
    body: 'fill-info/20 stroke-info',
    text: 'fill-info-text',
    swatch: 'bg-info/20 border-info',
  },
  success: {
    body: 'fill-success/20 stroke-success',
    text: 'fill-success-text',
    swatch: 'bg-success/20 border-success',
  },
  warning: {
    body: 'fill-warning/20 stroke-warning',
    text: 'fill-warning-text',
    swatch: 'bg-warning/20 border-warning',
  },
  destructive: {
    body: 'fill-destructive/15 stroke-destructive',
    text: 'fill-destructive-text',
    swatch: 'bg-destructive/15 border-destructive',
  },
  primary: {
    body: 'fill-primary/15 stroke-primary',
    text: 'fill-primary',
    swatch: 'bg-primary/15 border-primary',
  },
} as const satisfies Record<FixtureTone, { body: string; text: string; swatch: string }>;

/** Each kind's name, shown on it until staff name it themselves. */
export const useFixtureNames = () => {
  const { t } = useTranslation('pms');

  return {
    wall: t('fixture-wall', 'Wall'),
    door: t('fixture-door', 'Door'),
    window: t('fixture-window', 'Window'),
    bar: t('fixture-bar', 'Bar'),
    kitchen: t('fixture-kitchen', 'Kitchen'),
    stage: t('fixture-stage', 'Stage'),
    sofa: t('fixture-sofa', 'Sofa'),
    plant: t('fixture-plant', 'Plant'),
    pillar: t('fixture-pillar', 'Pillar'),
    restroom: t('fixture-restroom', 'Restroom'),
    cashier: t('fixture-cashier', 'Cashier'),
    stairs: t('fixture-stairs', 'Stairs'),
    zone: t('fixture-zone', 'Zone'),
    text: t('fixture-text', 'Text'),
  } satisfies Record<FixtureKind, string>;
};

/** Kinds drawn as a labelled block: furniture and service points. */
const BLOCKS: ReadonlySet<FixtureKind> = new Set([
  'bar',
  'kitchen',
  'stage',
  'sofa',
  'restroom',
  'cashier',
]);

const line = { strokeWidth: 1.5, vectorEffect: 'non-scaling-stroke' } as const;

/** The door's leaf and its swing: hinged at the box's bottom-left, opening into the box. */
const Door = ({ fixture }: { fixture: DrawnFixture }) => {
  const { x, y, width, height } = fixture;
  const radius = Math.min(width, height);
  const hinge = { x, y: y + height };

  return (
    <g className="fill-none stroke-muted-foreground">
      <line
        x1={x}
        y1={y + height}
        x2={x + width}
        y2={y + height}
        {...line}
        className="stroke-background"
        strokeWidth={4}
      />
      <line x1={hinge.x} y1={hinge.y} x2={hinge.x} y2={hinge.y - radius} {...line} />
      <path
        d={`M ${hinge.x} ${hinge.y - radius} A ${radius} ${radius} 0 0 1 ${hinge.x + radius} ${hinge.y}`}
        strokeDasharray="3 3"
        {...line}
      />
    </g>
  );
};

/** A window in a wall: a pane between two thin lines. */
const Window = ({ fixture }: { fixture: DrawnFixture }) => (
  <g>
    <rect
      x={fixture.x}
      y={fixture.y}
      width={fixture.width}
      height={fixture.height}
      className="fill-background stroke-info"
      {...line}
    />
    <line
      x1={fixture.x}
      y1={fixture.y + fixture.height / 2}
      x2={fixture.x + fixture.width}
      y2={fixture.y + fixture.height / 2}
      className="stroke-info"
      {...line}
    />
  </g>
);

/** Steps across the stairs' box. */
const Stairs = ({ fixture }: { fixture: DrawnFixture }) => {
  const steps = Math.max(2, Math.round(fixture.height));

  return (
    <g className="fill-muted stroke-muted-foreground">
      <rect x={fixture.x} y={fixture.y} width={fixture.width} height={fixture.height} {...line} />
      {Array.from({ length: steps - 1 }, (_, index) => {
        const at = fixture.y + ((index + 1) * fixture.height) / steps;

        return (
          <line key={at} x1={fixture.x} y1={at} x2={fixture.x + fixture.width} y2={at} {...line} />
        );
      })}
    </g>
  );
};

const Body = ({ fixture }: { fixture: DrawnFixture }) => {
  const { x, y, width, height, kind } = fixture;
  const tone = FIXTURE_TONES[fixture.tone];
  const { cx, cy } = centreOf(fixture);

  switch (kind) {
    case 'wall':
      return <rect x={x} y={y} width={width} height={height} className="fill-muted-foreground" />;
    case 'door':
      return <Door fixture={fixture} />;
    case 'window':
      return <Window fixture={fixture} />;
    case 'stairs':
      return <Stairs fixture={fixture} />;
    case 'plant':
      return (
        <ellipse
          cx={cx}
          cy={cy}
          rx={width / 2}
          ry={height / 2}
          className={FIXTURE_TONES.success.body}
          {...line}
        />
      );
    case 'pillar':
      return (
        <rect
          x={x}
          y={y}
          width={width}
          height={height}
          className="fill-muted-foreground/60 stroke-muted-foreground"
          {...line}
        />
      );
    case 'zone':
      return (
        <rect
          x={x}
          y={y}
          width={width}
          height={height}
          rx={0.4}
          strokeDasharray="6 4"
          className={tone.body}
          {...line}
        />
      );
    case 'text':
      return null;
    default:
      return (
        <rect
          x={x}
          y={y}
          width={width}
          height={height}
          rx={kind === 'sofa' ? 0.8 : 0.3}
          className={tone.body}
          {...line}
        />
      );
  }
};

/** The fixture's name: on a block's centre, a zone's top-left, or as the text itself. */
const Caption = ({ fixture }: { fixture: DrawnFixture }) => {
  const names = useFixtureNames();
  const pixel = usePixel();
  const tone = FIXTURE_TONES[fixture.tone];
  const { cx, cy } = centreOf(fixture);

  const text =
    fixture.label ||
    (BLOCKS.has(fixture.kind) || fixture.kind === 'zone' ? names[fixture.kind] : '');

  if (!text) return null;

  if (fixture.kind === 'text') {
    return (
      <text
        x={cx}
        y={cy}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={Math.max(fixture.height * 0.8, 10 * pixel)}
        className={cn('font-medium', tone.text)}
      >
        {text}
      </text>
    );
  }

  const zone = fixture.kind === 'zone';

  const size = zone
    ? Math.max(0.9, 11 * pixel)
    : Math.max(Math.min(fixture.width, fixture.height) * 0.3, 10 * pixel);

  return (
    <text
      x={zone ? fixture.x + size * 0.5 : cx}
      y={zone ? fixture.y + size * 1.1 : cy}
      textAnchor={zone ? 'start' : 'middle'}
      dominantBaseline="central"
      fontSize={size}
      className={cn('font-medium select-none', tone.text)}
    >
      {text}
    </text>
  );
};

/** One fixture from above, turned about its centre. */
export const FixtureFigure = ({
  fixture,
  className,
}: {
  fixture: DrawnFixture;
  className?: string;
}) => {
  const { cx, cy } = centreOf(fixture);

  return (
    <g
      transform={`rotate(${fixture.rotation} ${cx} ${cy})`}
      className={cn('pointer-events-none', className)}
    >
      <Body fixture={fixture} />
      <Caption fixture={fixture} />
    </g>
  );
};

/** Zones first, so the rest stands on them. */
export const layered = <T extends { kind: FixtureKind }>(fixtures: T[]) =>
  fixtures.toSorted((a, b) => Number(b.kind === 'zone') - Number(a.kind === 'zone'));

/** A saved plan's fixtures, under its tables. */
export const Fixtures = ({ fixtures }: { fixtures: Fixture[] }) => (
  <g aria-hidden>
    {layered(fixtures).map((fixture) => (
      <FixtureFigure key={fixture.id} fixture={fixture} />
    ))}
  </g>
);
