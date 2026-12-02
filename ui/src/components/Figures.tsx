import type { Icon } from '@tabler/icons-react';
import { Card, cn } from 'erxes-ui';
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
}) => (
  <div className={cn('flex min-w-0 flex-col gap-1', wide && 'col-span-full')}>
    {to ? (
      <Link
        to={to}
        className="text-xs wrap-break-word text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
      >
        {label}
      </Link>
    ) : (
      <span className="text-xs wrap-break-word text-muted-foreground">{label}</span>
    )}
    <span className={VALUE_TONES[tone]}>{value}</span>
    {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    {children}
  </div>
);

/** A headline figure in its own card, after an icon. */
export const Metric = ({ icon: Icon, children }: { icon: Icon; children: ReactNode }) => (
  <Card className="min-w-0">
    <div className="flex items-start gap-3 p-4">
      <div className="rounded-md bg-primary/10 p-2 text-primary-text">
        <Icon className="size-5" aria-hidden />
      </div>
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  </Card>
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

/** A titled card that groups figures or a list. `count` follows the title: "Arrivals (2)". */
export const Group = ({
  title,
  count,
  actions,
  children,
}: {
  title: string;
  count?: number;
  actions?: ReactNode;
  children: ReactNode;
}) => (
  <Card className="min-w-0 overflow-hidden">
    <header className="flex items-center justify-between gap-2 border-b px-4 py-2">
      <h2 className="min-w-0 text-sm font-semibold wrap-break-word">
        {title}
        {count !== undefined && (
          <>
            {' '}
            <span className="font-normal text-muted-foreground">({count})</span>
          </>
        )}
      </h2>
      {actions}
    </header>
    {children}
  </Card>
);

/** Figures inside a `Group`, with air between them and no lines. `className` sets the columns. */
export const FigureGrid = ({ className, children }: { className: string; children: ReactNode }) => (
  <div className={cn('grid gap-x-6 gap-y-4 p-4', className)}>{children}</div>
);
