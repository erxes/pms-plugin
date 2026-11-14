import { Button } from 'erxes-ui';
import type { ReactNode } from 'react';

export const RowActions = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-wrap justify-end gap-1">{children}</div>
);

export const Act = ({
  onClick,
  disabled,
  children,
}: {
  onClick: () => void;
  disabled?: boolean;
  children: string;
}) => (
  <Button size="xs" variant="outline" disabled={disabled} onClick={onClick}>
    {children}
  </Button>
);
