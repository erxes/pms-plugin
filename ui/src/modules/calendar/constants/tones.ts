/**
 * Each bar kind, a reservation status, a room block or a temporary hold, with its border and
 * fill and its text colour, in the legend's order.
 */
const TONES: [tone: string, style: string, text: string][] = [
  ['pending', 'border-l-2 border-warning bg-warning/20', 'text-warning-text'],
  [
    'hold_expired',
    'border-l-2 border-dashed border-warning/60 bg-muted/60',
    'text-muted-foreground line-through',
  ],
  ['confirmed', 'border-l-2 border-success bg-success/20', 'text-success-text'],
  ['checked_in', 'border-l-2 border-info bg-info/20', 'text-info-text'],
  // In house past check-out: the room is still theirs tonight, until the desk extends or checks out.
  ['overstay', 'border-2 border-destructive bg-info/20', 'text-info-text'],
  ['checked_out', 'border-l-2 border-primary/50 bg-primary/10', 'text-primary-text'],
  ['out_of_order', 'border-l-2 border-destructive bg-destructive/20', 'text-destructive-text'],
  ['out_of_service', 'border-l-2 border-dashed border-warning bg-warning/10', 'text-warning-text'],
  ['temporary_hold', 'border border-dashed border-primary/50 bg-primary/10', 'text-primary-text'],
];

const BAR = 'pms-bar z-10 mx-0.5 my-1 block truncate rounded px-2 py-1 text-xs font-medium';

/** How a bar looks for a reservation status, room block or temporary hold. */
export const BAR_TONES: Record<string, string> = Object.fromEntries(
  TONES.map(([tone, style, text]) => [tone, `${BAR} ${style} ${text}`]),
);

export const FALLBACK_TONE = `${BAR} border-l-2 border-muted-foreground/50 bg-muted text-muted-foreground`;

/** The legend's swatch for each bar kind: a short bar in the same colours, in the legend's order. */
export const SWATCHES: [tone: string, className: string][] = TONES.map(([tone, style]) => [
  tone,
  `h-3 w-5 shrink-0 rounded-sm ${style}`,
]);
