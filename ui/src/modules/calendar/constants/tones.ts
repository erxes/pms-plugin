/** How a bar looks for a reservation status, room block or temporary hold. */
export const BAR_TONES: Record<string, string> = {
  pending:
    'pms-bar z-10 mx-0.5 my-1 block truncate rounded border-l-2 border-warning bg-warning/20 px-2 py-1 text-xs font-medium text-warning-text',
  hold_expired:
    'pms-bar z-10 mx-0.5 my-1 block truncate rounded border-l-2 border-dashed border-warning/60 bg-muted/60 px-2 py-1 text-xs font-medium text-muted-foreground line-through',
  confirmed:
    'pms-bar z-10 mx-0.5 my-1 block truncate rounded border-l-2 border-success bg-success/20 px-2 py-1 text-xs font-medium text-success-text',
  checked_in:
    'pms-bar z-10 mx-0.5 my-1 block truncate rounded border-l-2 border-info bg-info/20 px-2 py-1 text-xs font-medium text-info-text',
  checked_out:
    'pms-bar z-10 mx-0.5 my-1 block truncate rounded border-l-2 border-primary/50 bg-primary/10 px-2 py-1 text-xs font-medium text-primary-text',
  out_of_order:
    'pms-bar z-10 mx-0.5 my-1 block truncate rounded border-l-2 border-destructive bg-destructive/20 px-2 py-1 text-xs font-medium text-destructive-text',
  out_of_service:
    'pms-bar z-10 mx-0.5 my-1 block truncate rounded border-l-2 border-dashed border-warning bg-warning/10 px-2 py-1 text-xs font-medium text-warning-text',
  temporary_hold:
    'pms-bar z-10 mx-0.5 my-1 block truncate rounded border border-dashed border-primary/50 bg-primary/10 px-2 py-1 text-xs font-medium text-primary-text',
};

export const FALLBACK_TONE =
  'pms-bar z-10 mx-0.5 my-1 block truncate rounded border-l-2 border-muted-foreground/50 bg-muted px-2 py-1 text-xs font-medium text-muted-foreground';

/** The same colours as a legend's swatches, in the order the legend lists them. */
export const SWATCHES: [tone: string, className: string][] = [
  ['pending', 'size-2.5 shrink-0 rounded-sm border-l-2 border-warning bg-warning/20'],
  [
    'hold_expired',
    'size-2.5 shrink-0 rounded-sm border-l-2 border-dashed border-warning/60 bg-muted/60',
  ],
  ['confirmed', 'size-2.5 shrink-0 rounded-sm border-l-2 border-success bg-success/20'],
  ['checked_in', 'size-2.5 shrink-0 rounded-sm border-l-2 border-info bg-info/20'],
  ['checked_out', 'size-2.5 shrink-0 rounded-sm border-l-2 border-primary/50 bg-primary/10'],
  ['out_of_order', 'size-2.5 shrink-0 rounded-sm border-l-2 border-destructive bg-destructive/20'],
  [
    'out_of_service',
    'size-2.5 shrink-0 rounded-sm border-l-2 border-dashed border-warning bg-warning/10',
  ],
  [
    'temporary_hold',
    'size-2.5 shrink-0 rounded-sm border border-dashed border-primary/50 bg-primary/10',
  ],
];
