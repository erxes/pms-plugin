import { Badge, type BadgeProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { label } from '../lib/format.ts';

type Variant = NonNullable<BadgeProps['variant']>;

const VARIANTS: Record<string, Variant> = {
  draft: 'muted',
  pending: 'warning',
  open: 'info',
  in_progress: 'info',
  awaiting_inspection: 'warning',
  in_house: 'info',
  active: 'success',
  confirmed: 'success',
  checked_in: 'info',
  checked_out: 'secondary',
  completed: 'success',
  done: 'success',
  paid: 'success',
  closed: 'secondary',
  cancelled: 'destructive',
  no_show: 'destructive',
  failed: 'destructive',
  expired: 'destructive',
  released: 'muted',
  archived: 'muted',
  inactive: 'muted',
  refunded: 'secondary',
  vacant_clean: 'success',
  inspected: 'success',
  vacant_dirty: 'warning',
  occupied: 'info',
  out_of_order: 'destructive',
  out_of_service: 'muted',
  low: 'muted',
  normal: 'secondary',
  high: 'warning',
  urgent: 'destructive',
};

export const StatusBadge = ({ status }: { status: string }) => {
  const { t } = useTranslation('pms');

  return <Badge variant={VARIANTS[status] ?? 'secondary'}>{t(label(status))}</Badge>;
};
