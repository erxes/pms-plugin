import type { ReactNode } from 'react';
import type { CsvCell } from '@/reports/utils/csv.ts';

export interface Column<T> {
  /** Names a column apart from its label, so a report can find one it shares with another. */
  key?: string;
  header: string;
  align?: 'end';
  size?: number;
  cell: (row: T) => ReactNode;
  csv: (row: T) => CsvCell;
}
