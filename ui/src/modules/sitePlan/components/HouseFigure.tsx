import { cn } from 'erxes-ui';
import { centreOf } from '@/restaurant/components/floor/geometry.ts';
import { TableLabel, TableOutline } from '@/restaurant/components/floor/TableShapes.tsx';
import type { House } from '@/sitePlan/types.ts';

/** A room from above: a house's roof or a round ger, its door at the bottom, its number upright. */
export const HouseFigure = ({
  house,
  number,
  className,
}: {
  house: House;
  number: string;
  className: string;
}) => {
  const { cx, cy } = centreOf(house);
  const placement = { ...house, kind: house.kind === 'ger' ? 'round' : 'square' } as const;
  const door = Math.min(1, house.width / 3);

  return (
    <g className="pointer-events-none">
      <TableOutline table={placement} className={className} />
      <line
        x1={cx - door / 2}
        y1={house.y + house.height}
        x2={cx + door / 2}
        y2={house.y + house.height}
        transform={`rotate(${house.rotation} ${cx} ${cy})`}
        strokeWidth={5}
        vectorEffect="non-scaling-stroke"
        className={cn(className, 'fill-none')}
      />
      <TableLabel table={placement} label={number} />
    </g>
  );
};
