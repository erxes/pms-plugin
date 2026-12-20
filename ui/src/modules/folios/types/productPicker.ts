import type { Icon } from '@tabler/icons-react';

export interface ProductPick {
  id: string;
  name: string;
  price: number;
  currency: string | null;
  /** Goods leave an outlet's stock when sold; services don't. */
  kind: 'goods' | 'service';
}

export interface ProductListProps {
  value: ProductPick | null;
  hidden: string[];
  onPick: (pick: ProductPick | null) => void;
  noneLabel?: string;
}

export interface ProductFieldProps {
  label: string;
  icon: Icon;
  value: ProductPick | null;
  hidden: string[];
  onChange: (pick: ProductPick | null) => void;
  noneLabel?: string;
}
