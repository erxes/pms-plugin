import { IconArrowRight } from '@tabler/icons-react';
import { buttonVariants, Card } from 'erxes-ui';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';

/**
 * A titled part of a page: a card with its title, one line on what it holds and its buttons.
 * The body runs edge to edge, so a list's rules meet the card; give figures or text their own padding.
 */
export const Section = ({
  title,
  description,
  actions,
  children,
}: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
}) => (
  <Card className="min-w-0 overflow-hidden">
    <header className="flex flex-wrap items-center justify-between gap-2 border-b px-4 py-3">
      <div className="flex min-w-0 flex-col gap-0.5">
        <h2 className="text-base font-semibold wrap-break-word">{title}</h2>
        {description && <p className="text-sm text-muted-foreground">{description}</p>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </header>
    {children}
  </Card>
);

/** A section's link to the page it summarises, such as a report or the whole queue. */
export const SectionLink = ({
  to,
  label,
  children,
}: {
  to: string;
  /** Names the link for a screen reader when its text alone, such as "View all", is not enough. */
  label?: string;
  children: ReactNode;
}) => (
  <Link to={to} aria-label={label} className={buttonVariants({ variant: 'outline', size: 'sm' })}>
    {children} <IconArrowRight />
  </Link>
);

/** A section title with how many rows it holds, such as "Arrivals (2)". */
export const withCount = (title: string, count?: number) =>
  count === undefined ? title : `${title} (${count})`;
