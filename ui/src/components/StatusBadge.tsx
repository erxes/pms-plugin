import { Badge, type BadgeProps } from 'erxes-ui';
import { useLabel } from '~/lib/format.ts';

type Variant = NonNullable<BadgeProps['variant']>;

const VARIANTS: Record<string, Variant> = {
  draft: 'default',
  published: 'success',
  pending: 'warning',
  hold_expired: 'muted',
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
  checked_out: 'muted',
  completed: 'success',
  done: 'success',
  paid: 'success',
  closed: 'muted',
  cancelled: 'destructive',
  voided: 'destructive',
  no_show: 'destructive',
  failed: 'destructive',
  unconfirmed: 'warning',
  expired: 'destructive',
  released: 'muted',
  archived: 'muted',
  inactive: 'warning',
  refunded: 'default',
  vacant_clean: 'success',
  inspected: 'success',
  vacant_dirty: 'warning',
  occupied: 'info',
  out_of_order: 'destructive',
  out_of_service: 'warning',
  sent: 'info',
  served: 'success',
  low: 'muted',
  normal: 'secondary',
  high: 'warning',
  urgent: 'destructive',
  // Channel connections, the bookings OTAs send and the messages to Channex.
  mapping: 'info',
  paused: 'warning',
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
  dead: 'destructive',
  refused: 'destructive',
  unauthorized: 'destructive',
  // Approval requests.
  processing: 'info',
  approved: 'success',
  rejected: 'destructive',
};

const variantOf = (status: string) => VARIANTS[status] ?? 'secondary';

const COLORS: Partial<Record<Variant, string>> = {
  default: 'var(--primary)',
  success: 'var(--success)',
  warning: 'var(--warning)',
  destructive: 'var(--destructive)',
  info: 'var(--info)',
};

export const statusColor = (status: string) => COLORS[variantOf(status)] ?? 'var(--border)';

export const StatusBadge = ({ status }: { status: string }) => {
  const valueName = useLabel();
  const label = valueName(status);

  return (
    <Badge variant={variantOf(status)} title={label} className="max-w-full">
      <span className="truncate">{label}</span>
    </Badge>
  );
};
