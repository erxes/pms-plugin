import type { Icon } from '@tabler/icons-react';
import { cn, Empty } from 'erxes-ui';
import type { ComponentType, ReactNode } from 'react';

/** Every empty state's hint wraps at one width, so the empty states read alike. */
const HINT = 'max-w-80';

/**
 * The empty state of a card, a tab or a panel section: an icon, what is missing, one line on
 * why or what fills it, and at most one action. A whole page uses `AreaEmpty`.
 */
export const Blank = ({
  icon: BlankIcon,
  title,
  hint,
  action,
}: {
  icon?: Icon;
  title: string;
  hint?: ReactNode;
  action?: ReactNode;
}) => (
  <Empty size="sm">
    <Empty.Header>
      {BlankIcon && (
        <Empty.Media variant="icon">
          <BlankIcon />
        </Empty.Media>
      )}
      <Empty.Title>{title}</Empty.Title>
      {hint && <Empty.Description className={HINT}>{hint}</Empty.Description>}
    </Empty.Header>
    {action && <Empty.Content>{action}</Empty.Content>}
  </Empty>
);

/**
 * A whole page or work area with nothing to show: what is missing, why, and one action.
 * `className` sizes or places it, such as a minimum height or over an empty table.
 */
export const AreaEmpty = ({
  icon: ShownIcon,
  title,
  hint,
  action,
  className,
}: {
  icon: ComponentType<{ className?: string }>;
  title: string;
  hint: ReactNode;
  action?: ReactNode;
  className?: string;
}) => (
  <Empty className={cn('flex-1', className)}>
    <Empty.Header>
      <Empty.Media variant="icon">
        <ShownIcon />
      </Empty.Media>
      <Empty.Title>{title}</Empty.Title>
      <Empty.Description className={HINT}>{hint}</Empty.Description>
    </Empty.Header>
    {action && <Empty.Content>{action}</Empty.Content>}
  </Empty>
);
