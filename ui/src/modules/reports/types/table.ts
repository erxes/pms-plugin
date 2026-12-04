import type { ReactNode } from 'react';
import type { CsvCell } from '@/reports/utils/csv.ts';

export interface Column<T> {
  header: string;
  align?: 'end';
  size?: number;
  cell: (row: T) => ReactNode;
  csv: (row: T) => CsvCell;
}
