import { cn } from 'erxes-ui';
import type { ReactNode } from 'react';
import { tabRowSize } from './TabBody.tsx';

export const LineRow = ({
  name,
  amount,
  detail,
  date,
  muted,
  footer,
  actions,
}: {
  name: ReactNode;
  amount: ReactNode;
  detail: ReactNode;
  date: ReactNode;
  muted?: boolean;
  /** A line under the detail, for the row's own visible action. */
  footer?: ReactNode;
  actions?: ReactNode;
}) => (
  <li className={cn('flex items-center gap-1 rounded-md hover:bg-accent', tabRowSize)}>
    <span
      className={
        muted
          ? 'flex min-w-0 flex-1 flex-col gap-0.5 text-muted-foreground'
          : 'flex min-w-0 flex-1 flex-col gap-0.5'
      }
    >
      <span className="flex w-full min-w-0 items-center gap-2">
        <span className="truncate font-medium">{name}</span>
        <span className="ml-auto flex-none tabular-nums">{amount}</span>
      </span>
      <span className="flex w-full min-w-0 flex-wrap items-center gap-x-2 text-muted-foreground">
        <span className="truncate">{detail}</span>
        <span className="ml-auto min-w-0 text-right wrap-break-word">{date}</span>
      </span>
      {footer && (
        <span className="flex w-full min-w-0 flex-wrap items-center gap-x-2 gap-y-1 pt-1 empty:hidden">
          {footer}
        </span>
      )}
    </span>
    <span className="w-8 flex-none">{actions}</span>
  </li>
);
