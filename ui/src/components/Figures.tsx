import { Card, cn } from 'erxes-ui';
import type { ReactNode } from 'react';

const VALUE_TONES = {
  default: 'text-xl font-semibold wrap-break-word tabular-nums',
  warning: 'text-xl font-semibold wrap-break-word text-warning-text tabular-nums',
};

/** One figure: its label, then the value, then a line of context. */
export const Figure = ({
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
  <div className="flex min-w-0 flex-col gap-1">
    <span className="text-xs wrap-break-word text-muted-foreground">{label}</span>
    <span className={VALUE_TONES[tone]}>{value}</span>
    {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
    {children}
  </div>
);

/** Figures as the cells of one panel, split by hairlines. `className` sets the columns. */
export const FigureStrip = ({
  className,
  children,
}: {
  className: string;
  children: ReactNode;
}) => (
  <div
    className={cn(
      'grid gap-px overflow-hidden rounded-lg border bg-border *:bg-background *:p-4',
      className,
    )}
  >
    {children}
  </div>
);

/** A thin bar filled to `percent`, such as occupancy. */
export const Meter = ({ percent }: { percent: number }) => {
  const cssVariables: Record<`--${string}`, string> = {
    '--fill': `${Math.min(Math.max(percent, 0), 100)}%`,
  };

  return (
    <div className="mt-1 h-1 overflow-hidden rounded-full bg-muted" style={cssVariables}>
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
