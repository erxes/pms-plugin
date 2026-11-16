import type { ReactNode } from 'react';

export const LineRow = ({
  name,
  amount,
  detail,
  date,
  muted,
  actions,
}: {
  name: ReactNode;
  amount: ReactNode;
  detail: ReactNode;
  date: ReactNode;
  muted?: boolean;
  actions?: ReactNode;
}) => (
  <li className="flex items-center gap-1 rounded-sm px-2 py-1.5 text-xs hover:bg-accent">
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
      <span className="flex w-full min-w-0 items-center gap-2 text-muted-foreground">
        <span className="truncate">{detail}</span>
        <span className="ml-auto flex-none">{date}</span>
      </span>
    </span>
    <span className="w-8 flex-none">{actions}</span>
  </li>
);
