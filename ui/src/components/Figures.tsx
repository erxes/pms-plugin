import { IconArrowRight, IconChevronRight, type Icon } from '@tabler/icons-react';
import { buttonVariants, Card, cn } from 'erxes-ui';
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

/**
 * A titled card that groups figures or a list. `count` follows the title: "Arrivals (2)".
 * `icon` marks the card. `to` links it to the page it summarises: a button named `linkLabel`,
 * or without one the title itself, so cards that all open a report don't repeat one button.
 */
export const Group = ({
  title,
  count,
  actions,
  icon: TitleIcon,
  to,
  linkLabel,
  children,
}: {
  title: string;
  count?: number;
  actions?: ReactNode;
  icon?: Icon;
  to?: string;
  linkLabel?: string;
  children: ReactNode;
}) => (
  <Card className="min-w-0 overflow-hidden">
    <header
      className={cn(
        'flex items-center justify-between gap-2 border-b px-4 py-2',
        TitleIcon && 'bg-muted/40',
      )}
    >
      <h2 className="flex min-w-0 items-center gap-2 text-sm font-semibold wrap-break-word">
        {TitleIcon && (
          <span className="rounded-md bg-primary/10 p-1 text-primary-text">
            <TitleIcon className="size-4" aria-hidden />
          </span>
        )}
        {to && !linkLabel ? (
          <Link
            to={to}
            className="group/title flex min-w-0 items-center gap-0.5 rounded-sm hover:text-primary-text focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
          >
            {title}
            <IconChevronRight
              aria-hidden
              className="size-4 shrink-0 text-muted-foreground transition-transform group-hover/title:translate-x-0.5"
            />
          </Link>
        ) : (
          title
        )}
        {count !== undefined && (
          <>
            {' '}
            <span className="font-normal text-muted-foreground">({count})</span>
          </>
        )}
      </h2>
      {(actions || linkLabel) && (
        <div className="flex shrink-0 items-center gap-2">
          {actions}
          {to && linkLabel && (
            <Link to={to} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
              {linkLabel} <IconArrowRight />
            </Link>
          )}
        </div>
      )}
    </header>
    {children}
  </Card>
);

/** Figures inside a `Group`, with air between them and no lines. `className` sets the columns. */
export const FigureGrid = ({ className, children }: { className: string; children: ReactNode }) => (
  <div className={cn('grid gap-x-6 gap-y-4 p-4', className)}>{children}</div>
);
