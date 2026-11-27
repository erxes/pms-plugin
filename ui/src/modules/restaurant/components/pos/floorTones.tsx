import { cn } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { CheckListed } from '@/restaurant/types.ts';

/** How a table reads on the floor: what waits there decides its colours, the first that fits. */
export type Tone = 'ready' | 'unsent' | 'seated' | 'reserved' | 'free';

/** The colours of each tone, shared by the tables and the legend. */
export const TONES = {
  ready: {
    table: 'fill-success/20 stroke-success',
    label: 'fill-success-text',
    badge: 'fill-success',
    swatch: 'border-success bg-success/20',
  },
  unsent: {
    table: 'fill-warning/25 stroke-warning',
    label: 'fill-warning-text',
    badge: 'fill-warning',
    swatch: 'border-warning bg-warning/25',
  },
  seated: {
    table: 'fill-primary/15 stroke-primary',
    label: 'fill-primary',
    badge: 'fill-primary',
    swatch: 'border-primary bg-primary/15',
  },
  reserved: {
    table: 'fill-info/15 stroke-info',
    label: 'fill-info-text',
    badge: 'fill-info',
    swatch: 'border-info bg-info/15',
  },
  free: {
    table: 'fill-card stroke-border',
    label: 'fill-muted-foreground',
    badge: 'fill-muted-foreground',
    swatch: 'border-border bg-card',
  },
} as const satisfies Record<Tone, Record<'table' | 'label' | 'badge' | 'swatch', string>>;

/**
 * Dishes waiting at the pass stand out over an order not sent yet, both over a table seated, and
 * a free table booked within the hour over one simply free.
 */
export const toneOf = (checks: CheckListed[], booked: boolean): Tone => {
  if (checks.some((check) => check.ready > 0)) return 'ready';

  if (checks.some((check) => check.unsent > 0)) return 'unsent';

  if (checks.length) return 'seated';

  return booked ? 'reserved' : 'free';
};

/** What each colour means. */
export const Legend = () => {
  const { t } = useTranslation('pms');

  const keys: { tone: Tone; label: string }[] = [
    { tone: 'free', label: t('Free') },
    { tone: 'reserved', label: t('legend-reserved', 'Booked within the hour') },
    { tone: 'seated', label: t('legend-seated', 'Seated') },
    { tone: 'unsent', label: t('legend-unsent', 'Not sent to the kitchen') },
    { tone: 'ready', label: t('Ready at the pass') },
  ];

  return (
    <ul
      aria-label={t('legend', 'What the colours mean')}
      className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground"
    >
      {keys.map((key) => (
        <li key={key.tone} className="flex items-center gap-1.5">
          <span aria-hidden className={cn('size-3 rounded-sm border', TONES[key.tone].swatch)} />
          {key.label}
        </li>
      ))}
    </ul>
  );
};
