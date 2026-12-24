import { Card, cn } from 'erxes-ui';
import { type ReactNode, useId } from 'react';
import { Link } from 'react-router-dom';

/**
 * A titled part of a page: a card with its title, one line on what it holds and its buttons.
 * The title names it as a region, so a screen reader can jump to it.
 * The body runs edge to edge, so a list's rules meet the card; give figures or text their own padding.
 * `className` lays the card out in its place, such as a column that fills a grid cell.
 */
export const Section = ({
  title,
  description,
  actions,
  className,
  children,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  className?: string;
  children: ReactNode;
}) => {
  const titleId = useId();

  return (
    <section aria-labelledby={titleId} className={cn('flex min-w-0 flex-col', className)}>
      <Card className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
          <div className="flex min-w-0 flex-col gap-0.5">
            <h2 id={titleId} className="text-base font-semibold wrap-break-word">
              {title}
            </h2>
            {description && <p className="text-sm text-muted-foreground">{description}</p>}
          </div>
          {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
        </header>
        {children}
      </Card>
    </section>
  );
};

/**
 * A section's link to the page it summarises, such as a report or the whole queue: a plain text
 * link, as core's dashboards have it. `label` says where it goes and is read out after the short text
 * that shows, such as "Details", since that text repeats on every section.
 */
export const SectionLink = ({
  to,
  label,
  children,
}: {
  to: string;
  label: string;
  children: ReactNode;
}) => (
  <Link
    to={to}
    className="relative shrink-0 rounded-sm text-xs font-medium text-primary-text underline-offset-2 hover:underline focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none"
  >
    {children}
    <span className="sr-only">: {label}</span>
  </Link>
);

/** A section title with how many rows it holds, such as "Arrivals (2)". */
export const withCount = (title: string, count?: number) =>
  count === undefined ? title : `${title} (${count})`;
