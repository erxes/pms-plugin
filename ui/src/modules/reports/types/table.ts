import type { ReactNode } from 'react';

export interface Column<T> {
  header: string;
  align?: 'end';
  cell: (row: T) => ReactNode;
}
