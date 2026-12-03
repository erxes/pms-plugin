import { Badge, type BadgeProps } from 'erxes-ui';
import { useLabel } from '~/lib/format.ts';

type Variant = NonNullable<BadgeProps['variant']>;

const VARIANTS: Record<string, Variant> = {
  draft: 'muted',
  pending: 'warning',
  overdue: 'warning',
  requested: 'warning',
  accepted: 'info',
  ready: 'success',
  booked: 'info',
  seated: 'success',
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
  voided: 'destructive',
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
  // Channel connections, the bookings OTAs send and the messages to Channex.
  mapping: 'muted',
  paused: 'muted',
  failing: 'destructive',
  received: 'info',
  applied: 'success',
  needs_attention: 'warning',
  new: 'info',
  modified: 'info',
  ok: 'success',
  warning: 'warning',
  error: 'destructive',
  retry: 'warning',
  refused: 'destructive',
  unauthorized: 'destructive',
};

export const StatusBadge = ({ status }: { status: string }) => {
  const valueName = useLabel();

  return <Badge variant={VARIANTS[status] ?? 'secondary'}>{valueName(status)}</Badge>;
};
