import type { ReactNode } from 'react';

export const TabBody = ({ children }: { children: ReactNode }) => (
  <div className="flex w-full min-w-0 flex-col gap-3 p-3">{children}</div>
);

/** A row of a tab's list: its padding and text size, larger at full size. */
export const tabRowSize = 'px-2 py-2 text-sm';
