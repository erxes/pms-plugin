import type { Icon } from '@tabler/icons-react';
import { Empty } from 'erxes-ui';
import type { ReactNode } from 'react';

/**
 * The empty state of a card, a tab or a panel section: an icon, what is missing, one line on
 * why or what fills it, and at most one action. A whole page or list uses `Empty` at full size.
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
      {hint && <Empty.Description className="max-w-72">{hint}</Empty.Description>}
    </Empty.Header>
    {action && <Empty.Content>{action}</Empty.Content>}
  </Empty>
);
