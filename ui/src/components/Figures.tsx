import { IconChevronRight } from '@tabler/icons-react';
import { cn, InfoCard } from 'erxes-ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

const VALUE_TONES = {
  default: 'text-xl font-semibold wrap-break-word tabular-nums',
  warning: 'text-xl font-semibold wrap-break-word text-warning-text tabular-nums',
};

/**
 * One figure: its label, then the value, then a line of context. `wide` takes a whole row.
 * `to` makes the label a link to the page that lists what it counts.
 */
export const Figure = ({
  label,
  value,
  hint,
  tone = 'default',
  wide = false,
  to,
  children,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: keyof typeof VALUE_TONES;
  wide?: boolean;
  to?: string;
  children?: ReactNode;
}) => {
  const body = (
    <>
      <span
        className={cn(
          'flex items-center gap-0.5 text-xs wrap-break-word',
          to ? 'font-medium text-primary-text' : 'text-muted-foreground',
        )}
      >
        {label}
        {to && (
          <IconChevronRight
            aria-hidden
            className="size-3.5 shrink-0 transition-transform group-hover/figure:translate-x-0.5"
          />
        )}
      </span>
      <span className={VALUE_TONES[tone]}>{value}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      {children}
    </>
  );

  if (!to)
    return <div className={cn('flex min-w-0 flex-col gap-1', wide && 'col-span-full')}>{body}</div>;

  // The whole tile is the link, with a frame and hover so it reads as something to press.
  return (
    <Link
      to={to}
      className={cn(
        'group/figure -m-2 flex min-w-0 flex-col gap-1 rounded-md border border-transparent p-2 transition-colors',
        'hover:border-primary/30 hover:bg-primary/5 focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none',
        wide && 'col-span-full',
      )}
    >
      {body}
    </Link>
  );
};

/** A headline figure, such as occupancy, in erxes-ui's dashboard tile: its name, value and context. */
export const Metric = ({
  label,
  value,
  hint,
  tone = 'default',
  children,
}: {
  label: string;
  value: ReactNode;
  hint?: ReactNode;
  tone?: keyof typeof VALUE_TONES;
  children?: ReactNode;
}) => (
  <InfoCard title={label} className="min-w-0">
    <InfoCard.Content>
      <span className={VALUE_TONES[tone]}>{value}</span>
      {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
      {children}
    </InfoCard.Content>
  </InfoCard>
);

/** A thin bar filled to `percent`, such as occupancy. */
export const Meter = ({ percent, className }: { percent: number; className?: string }) => {
  const cssVariables: Record<`--${string}`, string> = {
    '--fill': `${Math.min(Math.max(percent, 0), 100)}%`,
  };

  return (
    <div
      className={cn('mt-1 h-1 overflow-hidden rounded-full bg-muted', className)}
      style={cssVariables}
    >
      <div className="h-full w-(--fill) rounded-full bg-primary" />
    </div>
  );
};

/** Figures inside a `Section`, with air between them and no lines. `className` sets the columns. */
export const FigureGrid = ({ className, children }: { className: string; children: ReactNode }) => (
  <div className={cn('grid gap-x-6 gap-y-4 p-4', className)}>{children}</div>
);
