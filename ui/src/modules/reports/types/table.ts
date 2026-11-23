import type { ReactNode } from 'react';

export interface Column<T> {
  header: string;
  align?: 'end';
  size?: number;
  cell: (row: T) => ReactNode;
}
