import { footprintCorners } from '@pms/api/outline';
import { cn } from 'erxes-ui';
import type { ButtonHTMLAttributes, ComponentProps, ReactNode } from 'react';
import { centreOf, type Placement } from './geometry.ts';
import { usePixel } from './usePixel.ts';

/** One table seen from above, turned about its centre. */
export const TableOutline = ({ table, className }: { table: Placement; className: string }) => {
  const { cx, cy } = centreOf(table);
  const turn = `rotate(${table.rotation} ${cx} ${cy})`;
  const look = { strokeWidth: 1.5, vectorEffect: 'non-scaling-stroke', transform: turn } as const;

  return table.kind === 'round' ? (
    <ellipse
      cx={cx}
      cy={cy}
      rx={table.width / 2}
      ry={table.height / 2}
      className={className}
      {...look}
    />
  ) : (
    <rect
      x={table.x}
      y={table.y}
      width={table.width}
      height={table.height}
      rx={table.kind === 'square' ? 0.3 : 0.6}
      className={className}
      {...look}
    />
  );
};

/**
 * The table's label on its centre, upright however the table is turned: it grows with the
 * table, and never gets smaller than a readable size on screen.
 */
export const TableLabel = ({
  table,
  label,
  className,
}: {
  table: Placement;
  label: string;
  className?: string;
}) => {
  const { cx, cy } = centreOf(table);
  const pixel = usePixel();

  return (
    <text
      x={cx}
      y={cy}
      textAnchor="middle"
      dominantBaseline="central"
      fontSize={Math.max(Math.min(table.width, table.height) * 0.32, 12 * pixel)}
      className={cn('pointer-events-none fill-foreground font-medium select-none', className)}
    >
      {label}
    </text>
  );
};

/** A short line under the table's label, such as its next booking; it keeps a readable size. */
export const TableNote = ({
  table,
  text,
  className,
}: {
  table: Placement;
  text: string;
  className?: string;
}) => {
  const { cx, cy } = centreOf(table);
  const pixel = usePixel();
  const size = Math.max(Math.min(table.width, table.height) * 0.14, 9 * pixel);

  return (
    <text
      x={cx}
      y={cy + Math.max(Math.min(table.width, table.height) * 0.28, 14 * pixel)}
      textAnchor="middle"
      dominantBaseline="central"
      fontSize={size}
      className={cn('pointer-events-none fill-muted-foreground select-none', className)}
    >
      {text.length > 18 ? `${text.slice(0, 17)}…` : text}
    </text>
  );
};

/** A count on the table's top-right corner, as turned; it keeps a readable size on screen. */
export const TableBadge = ({
  table,
  count,
  className,
}: {
  table: Placement;
  count: number;
  className: string;
}) => {
  const pixel = usePixel();
  const corners = footprintCorners(table);
  const x = Math.max(...corners.map((corner) => corner.x));
  const y = Math.min(...corners.map((corner) => corner.y));
  const radius = Math.max(0.7, 10 * pixel);

  return (
    <g className="pointer-events-none">
      <circle cx={x} cy={y} r={radius} className={className} />
      <text
        x={x}
        y={y}
        textAnchor="middle"
        dominantBaseline="central"
        fontSize={radius * 1.1}
        className="fill-background font-semibold select-none"
      >
        {count}
      </text>
    </g>
  );
};

/** The table's area on the plan, turned with it: HTML inside the drawing, for what a tap opens. */
export const TableFrame = ({
  table,
  children,
}: {
  table: Pick<Placement, 'x' | 'y' | 'width' | 'height' | 'rotation'>;
  children: ReactNode;
}) => {
  const { cx, cy } = centreOf(table);

  return (
    <foreignObject
      x={table.x}
      y={table.y}
      width={table.width}
      height={table.height}
      transform={`rotate(${table.rotation} ${cx} ${cy})`}
    >
      {children}
    </foreignObject>
  );
};

/** The tap target filling a table's frame; a menu's trigger renders it too. */
export const TableTap = (props: ComponentProps<'button'>) => (
  <button
    type="button"
    className="block size-full cursor-pointer rounded-none outline-none"
    {...props}
  />
);

/**
 * A table's click and keyboard target: a native button over its outline, turned with it, so
 * a table focuses, clicks and takes keys like any button. The outline shows its focus.
 */
export const TableButton = ({
  table,
  label,
  ...props
}: {
  table: Pick<Placement, 'x' | 'y' | 'width' | 'height' | 'rotation'>;
  label: string;
} & ButtonHTMLAttributes<HTMLButtonElement>) => (
  <TableFrame table={table}>
    <TableTap aria-label={label} {...props} />
  </TableFrame>
);
